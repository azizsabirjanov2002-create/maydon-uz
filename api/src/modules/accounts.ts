import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { PaymentAccount, Prisma, PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import type { Config } from '../config.js';
import { audit } from '../shared/audit.js';
import { requireRole } from '../shared/auth.js';
import { Errors } from '../shared/errors.js';
import type { AccountValues, PaymentKind, PaymentProvider, PaymentService } from '../shared/payments.js';
import { formatDate, formatTime } from '../shared/time.js';
import { idParam } from '../shared/validation.js';

const cipherKey = (config: Config) => createHash('sha256').update(`payment-accounts:${config.ENCRYPTION_KEY}`).digest();

/** AES-256-GCM. The owner and the token go in too, so a lock cannot be moved to another row. */
export function seal(config: Config, row: { ownerId: number; token: string }, secrets: AccountValues): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', cipherKey(config), iv).setAAD(Buffer.from(`${row.ownerId}:${row.token}`));
  const text = Buffer.concat([cipher.update(JSON.stringify(secrets)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]).toString('base64');
}

function unseal(config: Config, row: PaymentAccount): AccountValues {
  if (!row.sealed) throw new Error(`the keys of payment account ${row.id} are erased`);
  const all = Buffer.from(row.sealed, 'base64');
  try {
    const decipher = createDecipheriv('aes-256-gcm', cipherKey(config), all.subarray(0, 12))
      .setAAD(Buffer.from(`${row.ownerId}:${row.token}`))
      .setAuthTag(all.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]).toString()) as AccountValues;
  } catch {
    throw new Error(`the keys of payment account ${row.id} cannot be read: was ENCRYPTION_KEY changed?`);
  }
}

/** The service that this account is with. Nothing when this installation does not offer it any more. */
export const kindOf = (service: PaymentService, account: { provider: string }): PaymentKind | undefined =>
  service.kinds.find((k) => k.name === account.provider);

/** The provider, working with this account. Null means the one account of the installation. */
export async function openProvider(config: Config, service: PaymentService, account: PaymentAccount | null): Promise<PaymentProvider> {
  if (!account) return service.kinds[0]!.open();
  const kind = kindOf(service, account);
  if (!kind) throw new Error(`account ${account.id} is with ${account.provider}, which is not in PAYMENTS any more`);
  return kind.open({ ...(account.details as AccountValues), ...unseal(config, account) });
}

/** Where this owner is paid now. */
export const currentAccount = (prisma: PrismaClient | Prisma.TransactionClient, ownerId: number) =>
  prisma.paymentAccount.findFirst({ where: { ownerId, retiredAt: null } });

/** Erases the keys of accounts that were replaced or disconnected, once no payment can need them. */
export async function forgetKeys(prisma: PrismaClient): Promise<number> {
  const { count } = await prisma.paymentAccount.updateMany({
    where: {
      retiredAt: { not: null },
      sealed: { not: null },
      payments: {
        none: {
          OR: [
            // News about these may still come
            { status: { in: ['PENDING', 'FAILED'] }, createdAt: { gt: new Date(Date.now() - 24 * 3_600_000) } },
            { status: 'REFUND_PENDING' },
            { status: 'PAID', booking: { status: 'CONFIRMED' } },
          ],
        },
      },
    },
    data: { sealed: null },
  });
  return count;
}

export const notifyUrl = (config: Config, account: { token: string } | null) =>
  `${config.API_URL}/payments/webhook${account ? `/${account.token}` : ''}`;

/** What an owner sees and does about being paid online. Secret fields go in and never come out. */
export async function accountRoutes(app: FastifyInstance, { config, payments: service }: AppContext) {
  const { prisma } = app;
  if (!service?.perOwner) return;
  app.addHook('preHandler', requireRole('OWNER'));

  const valuesOf = (kind: PaymentKind) =>
    z.object(Object.fromEntries(kind.accountFields.map((f) => [f.name, z.string().trim().min(1).max(500)])));
  const ConnectBody = z.object({
    /** May be left out where there is nothing to choose from */
    service: z.enum(service.kinds.map((k) => k.name) as [string, ...string[]]).default(service.kinds[0]!.name),
    values: z.record(z.string(), z.unknown()),
    password: z.string().max(200),
  });
  const DisconnectBody = z.object({ password: z.string().max(200) });
  // Guessing the password here must be as slow as guessing it at the door
  const limited = { config: { rateLimit: { max: config.AUTH_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } } };

  const present = (account: PaymentAccount | null) =>
    account && { service: account.provider, details: account.details, notifyUrl: notifyUrl(config, account), connectedAt: account.createdAt };

  /** An open session is not enough to send the money elsewhere. */
  async function checkPassword(ownerId: number, password: string) {
    const owner = await prisma.owner.findUnique({ where: { id: ownerId } });
    if (!owner?.isActive || !(await bcrypt.compare(password, owner.passwordHash))) throw Errors.passwordWrong();
  }
  const lockOwner = (tx: Prisma.TransactionClient, ownerId: number) =>
    tx.$queryRaw`SELECT id FROM owners WHERE id = ${ownerId} FOR UPDATE`;

  app.get('/payment-account', async (req) => ({
    services: service.kinds.map(({ name, title, accountFields: fields, guide }) => ({ name, title, fields, guide })),
    account: present(await currentAccount(prisma, req.user.sub)),
  }));

  /** Connects an account, or replaces the one that is there. */
  app.put('/payment-account', limited, async (req) => {
    const ownerId = req.user.sub;
    const body = ConnectBody.parse(req.body);
    const kind = service.kinds.find((k) => k.name === body.service)!;
    const values = z.object({ values: valuesOf(kind) }).parse({ values: body.values }).values as AccountValues;
    await checkPassword(ownerId, body.password);

    let provider: PaymentProvider;
    try {
      provider = await kind.open(values);
      await provider.check?.();
    } catch (err) {
      req.log.warn({ ownerId, reason: err instanceof Error ? err.name : 'unknown' }, 'payment account refused');
      throw Errors.accountRefused();
    }
    const part = (secret: boolean) =>
      Object.fromEntries(kind.accountFields.filter((f) => f.secret === secret).map((f) => [f.name, values[f.name]!]));
    const details = part(false);

    const account = await prisma.$transaction(async (tx) => {
      await lockOwner(tx, ownerId);
      const old = await currentAccount(tx, ownerId);
      // A new key for the same account: old payments and the address for notifications stay with it.
      const same =
        old?.provider === provider.name &&
        Object.keys(details).length > 0 &&
        Object.entries(details).every(([k, v]) => (old.details as AccountValues)[k] === v);
      const token = same ? old.token : randomBytes(24).toString('hex');
      const sealed = seal(config, { ownerId, token }, part(true));
      if (old && !same) await tx.paymentAccount.update({ where: { id: old.id }, data: { retiredAt: new Date() } });
      const saved = same
        ? await tx.paymentAccount.update({ where: { id: old.id }, data: { sealed } })
        : await tx.paymentAccount.create({ data: { ownerId, provider: provider.name, token, details, sealed } });
      await audit(tx, {
        entityType: 'payment_account',
        entityId: saved.id,
        action: same ? 'key_changed' : 'connected',
        actorRole: 'OWNER',
        actorId: ownerId,
      });
      return saved;
    });
    return { account: present(account) };
  });

  /** New bookings are paid at the venue from now on. */
  app.post('/payment-account/disconnect', limited, async (req) => {
    const ownerId = req.user.sub;
    await checkPassword(ownerId, DisconnectBody.parse(req.body).password);
    await prisma.$transaction(async (tx) => {
      await lockOwner(tx, ownerId);
      const old = await currentAccount(tx, ownerId);
      if (!old) throw Errors.notFound('Payment account');
      await tx.paymentAccount.update({ where: { id: old.id }, data: { retiredAt: new Date() } });
      await audit(tx, {
        entityType: 'payment_account',
        entityId: old.id,
        action: 'disconnected',
        actorRole: 'OWNER',
        actorId: ownerId,
      });
    });
    return { account: null };
  });

  // ── Money the owner has to give back by hand ─────────────

  app.get('/refunds', async (req) => {
    const rows = await prisma.payment.findMany({
      where: { status: 'REFUND_PENDING', refundByHand: true, account: { ownerId: req.user.sub } },
      orderBy: { updatedAt: 'asc' },
      include: { booking: { include: { field: { include: { venue: true } }, user: true } } },
    });
    return {
      refunds: rows.map(({ booking: b, ...p }) => ({
        id: p.id,
        amount: p.amount,
        reference: p.reference,
        date: formatDate(b.date),
        startTime: formatTime(b.startMinute),
        venue: b.field.venue.name,
        field: b.field.name,
        customer: { fullName: b.user?.fullName ?? b.guestName, phone: b.user?.phone ?? b.guestPhone },
      })),
    };
  });

  app.post('/refunds/:id/done', async (req) => {
    const id = idParam(req.params);
    const ownerId = req.user.sub;
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.payment.updateMany({
        where: { id, status: 'REFUND_PENDING', refundByHand: true, account: { ownerId } },
        data: { status: 'REFUNDED' },
      });
      if (count === 0) throw Errors.notFound('Refund');
      await audit(tx, { entityType: 'payment', entityId: id, action: 'refunded_by_hand', actorRole: 'OWNER', actorId: ownerId });
    });
    return { id, status: 'REFUNDED' };
  });
}
