import { type PaymentAccount, Prisma, type PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../app.js';
import type { Config } from '../config.js';
import { audit } from '../shared/audit.js';
import { AppError, Errors } from '../shared/errors.js';
import type { Ledger, News, PaymentRecord, PaymentService } from '../shared/payments.js';
import { currentAccount, notifyUrl, openProvider } from './accounts.js';

/** What the player pays online for a booking of this price. */
export const depositOf = (config: Config, total: number) => Math.ceil((total * config.DEPOSIT_PERCENT) / 100);

/** Can players pay this owner online right now? */
export const takesOnline = async (prisma: PrismaClient, service: PaymentService | null, ownerId: number) =>
  !!service && (!service.perOwner || (await currentAccount(prisma, ownerId)) !== null);

/**
 * Opens a payment for a booking that waits for one, or returns the one already open.
 * Runs outside any transaction, because it talks to the provider.
 */
export async function openPayment(
  prisma: PrismaClient,
  config: Config,
  service: PaymentService,
  booking: { id: number; ownerId: number; totalAmount: number; expiresAt: Date; description: string },
): Promise<{ url: string; amount: number }> {
  const open = await prisma.payment.findFirst({
    where: {
      bookingId: booking.id,
      status: 'PENDING',
      url: { not: null },
      // One that the service has begun to work on may be stuck. A new one is not.
      data: { equals: Prisma.DbNull },
    },
    orderBy: { id: 'desc' },
  });
  if (open) return { url: open.url!, amount: open.amount };

  const account = service.perOwner ? await currentAccount(prisma, booking.ownerId) : null;
  if (service.perOwner && !account) throw new Error(`owner ${booking.ownerId} has no payment account`);
  const provider = await openProvider(config, service, account);
  const payment = await prisma.payment.create({
    data: {
      bookingId: booking.id,
      accountId: account?.id,
      provider: provider.name,
      amount: depositOf(config, booking.totalAmount),
    },
  });
  const checkout = await provider.createCheckout({
    paymentId: payment.id,
    amount: payment.amount,
    currency: config.CURRENCY,
    currencyDecimals: config.CURRENCY_DECIMALS,
    description: booking.description,
    returnUrl: `${config.PUBLIC_URL}/bookings?paid=${booking.id}`,
    notifyUrl: notifyUrl(config, account),
    expiresAt: booking.expiresAt,
  });
  await prisma.payment.update({
    where: { id: payment.id },
    data: { reference: checkout.reference, url: checkout.url },
  });
  return { url: checkout.url, amount: payment.amount };
}

/** Marks what was paid for these bookings to be given back. Call sendRefunds() after the transaction. */
export function planRefunds(tx: Prisma.TransactionClient, bookingIds: number[]) {
  return tx.payment.updateMany({
    where: { bookingId: { in: bookingIds }, status: 'PAID' },
    data: { status: 'REFUND_PENDING' },
  });
}

/** Asks the service for every planned refund. What fails stays planned and is tried again. */
export async function sendRefunds(
  prisma: PrismaClient,
  config: Config,
  service: PaymentService | null,
  log: FastifyBaseLogger,
): Promise<number> {
  // Where only the seller can give money back, the owner does it and says so
  if (!service || service.manualRefunds) return 0;
  let done = 0;
  const waiting = await prisma.payment.findMany({
    where: { status: 'REFUND_PENDING', accountId: service.perOwner ? { not: null } : null },
    include: { account: true },
    // What failed goes to the end, so one broken account does not hold up the others
    orderBy: { updatedAt: 'asc' },
    take: 50,
  });
  for (const { id, account, provider: name } of waiting) {
    try {
      const provider = await openProvider(config, service, account);
      if (provider.name !== name) throw new Error(`paid through ${name}, which is not in use any more`);
      done += await prisma.$transaction(
        async (tx) => {
          // The lock keeps a second server, or a parallel request, from refunding twice.
          const [row] = await tx.$queryRaw<{ reference: string; amount: number }[]>`
            SELECT reference, amount FROM payments
            WHERE id = ${id} AND status = 'REFUND_PENDING' FOR UPDATE SKIP LOCKED`;
          if (!row) return 0;
          await provider.refund!({ paymentId: id, reference: row.reference, amount: row.amount });
          await tx.payment.update({ where: { id }, data: { status: 'REFUNDED' } });
          return 1;
        },
        { timeout: 30_000 },
      );
    } catch (err) {
      log.error({ err, paymentId: id }, 'refund failed, will try again');
      await prisma.payment.updateMany({ where: { id, status: 'REFUND_PENDING' }, data: { updatedAt: new Date() } });
    }
  }
  return done;
}

/** Gives back the time of bookings that were not paid for. */
export async function releaseUnpaid(prisma: PrismaClient | Prisma.TransactionClient, fieldId?: number): Promise<number> {
  const { count } = await prisma.booking.updateMany({
    where: { status: 'AWAITING_PAYMENT', expiresAt: { lte: new Date() }, fieldId },
    data: { status: 'CANCELLED', cancelledBy: 'SYSTEM' },
  });
  return count;
}

/** The payments of one account, and of no other. */
function ledgerOf(tx: Prisma.TransactionClient, provider: string, accountId: number | null): Ledger {
  const mine = { provider, accountId };
  const withBooking = { booking: { select: { status: true, expiresAt: true } } } as const;
  const record = (p: Prisma.PaymentGetPayload<{ include: typeof withBooking }>): PaymentRecord => ({
    paymentId: p.id,
    reference: p.reference,
    amount: p.amount,
    status: p.status,
    payable:
      (p.status === 'PENDING' || p.status === 'FAILED') &&
      p.booking.status === 'AWAITING_PAYMENT' &&
      p.booking.expiresAt! > new Date(),
    data: p.data,
  });
  return {
    async find(by) {
      const found = await tx.payment.findFirst({
        where:
          'reference' in by
            ? { ...mine, reference: by.reference }
            : {
                ...mine,
                id: {
                  in: (
                    await tx.$queryRaw<{ id: number }[]>`
                      SELECT id FROM payments
                      WHERE provider = ${provider} AND account_id IS NOT DISTINCT FROM ${accountId}::int
                        AND data @> ${JSON.stringify(by.data)}::jsonb`
                  ).map((r) => r.id),
                },
              },
        select: { id: true, bookingId: true },
      });
      if (!found) return null;
      // The booking first, as everywhere else, so that two requests cannot wait for each other
      await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${found.bookingId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${found.id} FOR UPDATE`;
      return record(await tx.payment.findUniqueOrThrow({ where: { id: found.id }, include: withBooking }));
    },
    async list(from, to) {
      const rows = await tx.payment.findMany({
        where: { ...mine, createdAt: { gte: from, lte: to } },
        include: withBooking,
        orderBy: { id: 'asc' },
      });
      return rows.filter((p) => p.data !== null).map(record);
    },
    async save(paymentId, data) {
      const { count } = await tx.payment.updateMany({ where: { ...mine, id: paymentId }, data: { data } });
      if (count === 0) throw new Error('not a payment of this account');
    },
  };
}

/** Writes down what happened. True when the money has to go back. */
async function apply(
  tx: Prisma.TransactionClient,
  mine: { provider: string; accountId: number | null },
  { reference, status }: Required<Pick<News, 'reference' | 'status'>>,
): Promise<boolean> {
  const payment = await tx.payment.findFirst({ where: { ...mine, reference } });
  if (!payment) throw Errors.notFound('Payment');
  await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${payment.bookingId} FOR UPDATE`;
  // Only the first news counts: services repeat themselves.
  const from = {
    PAID: ['PENDING', 'FAILED'] as const,
    FAILED: ['PENDING'] as const,
    REFUNDED: ['PAID', 'REFUND_PENDING'] as const,
  }[status];
  const changed = await tx.payment.updateMany({ where: { id: payment.id, status: { in: [...from] } }, data: { status } });
  if (changed.count === 0) return false;
  const note = (action: string) =>
    audit(tx, { entityType: 'booking', entityId: payment.bookingId, action, actorRole: 'SYSTEM' });
  if (status === 'REFUNDED') await note('refunded');
  if (status !== 'PAID') return false;

  const confirmed = await tx.booking.updateMany({
    where: { id: payment.bookingId, status: 'AWAITING_PAYMENT' },
    data: { status: 'CONFIRMED', expiresAt: null },
  });
  if (confirmed.count === 1) {
    await note('paid');
    return false;
  }
  // Too late: the time may belong to somebody else by now.
  await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUND_PENDING' } });
  return true;
}

export async function paymentRoutes(app: FastifyInstance, { config, payments: service }: AppContext) {
  const { prisma } = app;
  if (!service) return;

  // Signatures cover the exact bytes, so the body must not be parsed first.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => done(null, body));

  async function receive(req: FastifyRequest, reply: FastifyReply, account: PaymentAccount | null) {
    const provider = await openProvider(config, service!, account);
    const mine = { provider: provider.name, accountId: account?.id ?? null };
    let mustRefund = false;
    const news = await prisma.$transaction(
      async (tx) => {
        let heard: News | null;
        try {
          heard = await provider.readWebhook(
            { headers: req.headers, rawBody: (req.body as string) ?? '' },
            ledgerOf(tx, mine.provider, mine.accountId),
          );
        } catch (err) {
          req.log.warn({ err }, 'payment notification refused');
          throw new AppError(400, 'BAD_REQUEST', 'This notification is not genuine');
        }
        if (heard?.reference && heard.status) {
          mustRefund = await apply(tx, mine, { reference: heard.reference, status: heard.status });
        }
        return heard;
      },
      { timeout: 30_000 },
    );
    if (mustRefund) await sendRefunds(prisma, config, service, req.log);
    if (news?.reply) return reply.header('content-type', news.reply.type).send(news.reply.body);
    return reply.status(204).send();
  }

  if (!service.perOwner) {
    app.post('/webhook', (req, reply) => receive(req, reply, null));
    return;
  }
  // The address says whose account it is, and that account's key has to prove it.
  app.post('/webhook/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const account = await prisma.paymentAccount.findUnique({ where: { token } });
    if (!account?.sealed) throw Errors.notFound('Payment account');
    return receive(req, reply, account);
  });
}
