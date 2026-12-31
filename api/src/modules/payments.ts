import type { PaymentStatus, Prisma, PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { AppContext } from '../app.js';
import type { Config } from '../config.js';
import { audit } from '../shared/audit.js';
import { AppError, Errors } from '../shared/errors.js';
import type { PaymentProvider } from '../shared/payments.js';

/** What the player pays online for a booking of this price. */
export const depositOf = (config: Config, total: number) => Math.ceil((total * config.DEPOSIT_PERCENT) / 100);

/**
 * Opens a payment for a booking that waits for one, or returns the one already open.
 * Runs outside any transaction, because it talks to the provider.
 */
export async function openPayment(
  prisma: PrismaClient,
  config: Config,
  provider: PaymentProvider,
  booking: { id: number; totalAmount: number; expiresAt: Date; description: string },
): Promise<{ url: string; amount: number }> {
  const open = await prisma.payment.findFirst({
    where: { bookingId: booking.id, status: 'PENDING', url: { not: null } },
    orderBy: { id: 'desc' },
  });
  if (open) return { url: open.url!, amount: open.amount };

  const payment = await prisma.payment.create({
    data: { bookingId: booking.id, provider: provider.name, amount: depositOf(config, booking.totalAmount) },
  });
  const checkout = await provider.createCheckout({
    paymentId: payment.id,
    amount: payment.amount,
    currency: config.CURRENCY,
    currencyDecimals: config.CURRENCY_DECIMALS,
    description: booking.description,
    returnUrl: `${config.PUBLIC_URL}/bookings?paid=${booking.id}`,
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

/** Asks the provider for every planned refund. What fails stays planned and is tried again. */
export async function sendRefunds(
  prisma: PrismaClient,
  provider: PaymentProvider | null,
  log: FastifyBaseLogger,
): Promise<number> {
  if (!provider) return 0;
  let done = 0;
  const waiting = await prisma.payment.findMany({
    where: { status: 'REFUND_PENDING', provider: provider.name },
    select: { id: true },
    take: 50,
  });
  for (const { id } of waiting) {
    try {
      done += await prisma.$transaction(
        async (tx) => {
          // The lock keeps a second server, or a parallel request, from refunding twice.
          const [row] = await tx.$queryRaw<{ reference: string; amount: number }[]>`
            SELECT reference, amount FROM payments
            WHERE id = ${id} AND status = 'REFUND_PENDING' FOR UPDATE SKIP LOCKED`;
          if (!row) return 0;
          await provider.refund({ paymentId: id, reference: row.reference, amount: row.amount });
          await tx.payment.update({ where: { id }, data: { status: 'REFUNDED' } });
          return 1;
        },
        { timeout: 30_000 },
      );
    } catch (err) {
      log.error({ err, paymentId: id }, 'refund failed, will try again');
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

export async function paymentRoutes(app: FastifyInstance, { payments: provider }: AppContext) {
  const { prisma } = app;
  if (!provider) return;

  // Signatures cover the exact bytes, so the body must not be parsed first.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => done(null, body));

  app.post('/webhook', async (req, reply) => {
    let news: Awaited<ReturnType<PaymentProvider['readWebhook']>>;
    try {
      news = await provider.readWebhook({ headers: req.headers, rawBody: (req.body as string) ?? '' });
    } catch (err) {
      req.log.warn({ err }, 'payment notification refused');
      throw new AppError(400, 'BAD_REQUEST', 'This notification is not genuine');
    }
    if (!news) return reply.status(204).send();

    const { reference, status } = news;
    const mustRefund = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { provider_reference: { provider: provider.name, reference } },
      });
      if (!payment) throw Errors.notFound('Payment');
      // Only the first news counts: providers repeat themselves.
      const from: PaymentStatus[] = status === 'PAID' ? ['PENDING', 'FAILED'] : ['PENDING'];
      const changed = await tx.payment.updateMany({ where: { id: payment.id, status: { in: from } }, data: { status } });
      if (changed.count === 0 || status !== 'PAID') return false;

      const confirmed = await tx.booking.updateMany({
        where: { id: payment.bookingId, status: 'AWAITING_PAYMENT' },
        data: { status: 'CONFIRMED', expiresAt: null },
      });
      if (confirmed.count === 1) {
        await audit(tx, { entityType: 'booking', entityId: payment.bookingId, action: 'paid', actorRole: 'SYSTEM' });
        return false;
      }
      // Too late: the time may belong to somebody else by now.
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUND_PENDING' } });
      return true;
    });
    if (mustRefund) await sendRefunds(prisma, provider, req.log);
    return reply.status(204).send();
  });
}
