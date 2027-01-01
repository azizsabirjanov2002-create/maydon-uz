import type { Prisma, PrismaClient, ServiceBill } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import type { Config } from '../config.js';
import { audit } from '../shared/audit.js';
import { requireRole } from '../shared/auth.js';
import { Errors } from '../shared/errors.js';
import { formatDate, toDbDate, toLocal } from '../shared/time.js';
import { idParam } from '../shared/validation.js';

/**
 * What owners pay for the service. Free in two ways until you say otherwise: the tariff is zero,
 * and a moderator has to name the first month for each owner. Maydon only writes bills. It never
 * takes the money: owners pay as SERVICE_FEE_DETAILS says, and a moderator marks the bill as paid.
 */
export const tariffOf = (config: Config) =>
  config.SERVICE_FEE_MONTHLY > 0 || config.SERVICE_FEE_PERCENT > 0
    ? { monthly: config.SERVICE_FEE_MONTHLY, percent: config.SERVICE_FEE_PERCENT }
    : null;

/** The first day of the month, `shift` months away from now */
export function monthStart(config: Config, shift = 0): string {
  const [year, month] = toLocal(new Date(), config.TIMEZONE).date.split('-').map(Number);
  return formatDate(new Date(Date.UTC(year!, month! - 1 + shift, 1)));
}

/**
 * Writes the bills for the month that has just ended, one for each owner who pays. Only that month:
 * nobody gets a bill for an old one. Without anything to pay a bill is written too, so that a tariff
 * that changes later does not reach back.
 */
export async function writeBills(prisma: PrismaClient, config: Config): Promise<number> {
  const month = toDbDate(monthStart(config, -1));
  const next = toDbDate(monthStart(config));
  const { monthly, percent } = tariffOf(config) ?? { monthly: 0, percent: 0 };
  const owners = await prisma.owner.findMany({
    where: { feeFrom: { lte: month }, bills: { none: { month } } },
    select: { id: true },
  });
  let written = 0;
  for (const { id: ownerId } of owners) {
    // A venue that was added during the month starts to count with the next one
    const venues = await prisma.venue.count({ where: { ownerId, isActive: true, createdAt: { lt: month } } });
    // Games that players booked here and played. What the owner wrote down by hand is the owner's own business
    const games = await prisma.booking.aggregate({
      where: { field: { venue: { ownerId } }, userId: { not: null }, status: 'COMPLETED', date: { gte: month, lt: next } },
      _count: true,
      _sum: { totalAmount: true },
    });
    const turnover = games._sum.totalAmount ?? 0;
    const amount = monthly * venues + Math.round((turnover * percent) / 100);
    const { count } = await prisma.serviceBill.createMany({
      data: {
        ownerId, month, monthlyFee: monthly, venues, percent, bookings: games._count, turnover, amount,
        status: amount > 0 ? 'OPEN' : 'PAID',
      },
      // Another server was faster
      skipDuplicates: true,
    });
    if (amount > 0) written += count;
  }
  return written;
}

const monthOf = (date: Date) => formatDate(date).slice(0, 7);

const presentBill = (b: ServiceBill) => ({
  id: b.id,
  month: monthOf(b.month),
  monthlyFee: b.monthlyFee,
  venues: b.venues,
  percent: b.percent,
  bookings: b.bookings,
  turnover: Number(b.turnover),
  amount: Number(b.amount),
  status: b.status,
  settledAt: b.settledAt,
});
const REAL = { amount: { gt: 0 } } satisfies Prisma.ServiceBillWhereInput;

/** What an owner sees of it */
export async function ownerFeeRoutes(app: FastifyInstance, { config }: AppContext) {
  app.addHook('preHandler', requireRole('OWNER'));

  app.get('/service-fee', async (req) => {
    const owner = await app.prisma.owner.findUniqueOrThrow({
      where: { id: req.user.sub },
      include: { bills: { where: REAL, orderBy: { month: 'desc' }, take: 36 } },
    });
    return {
      tariff: tariffOf(config),
      from: owner.feeFrom && monthOf(owner.feeFrom),
      details: config.SERVICE_FEE_DETAILS || null,
      bills: owner.bills.map(presentBill),
    };
  });
}

const FromBody = z.object({
  /** YYYY-MM, or null for "free" */
  from: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'must be a month, YYYY-MM')
    .nullable(),
});

/** What a moderator sees and decides */
export async function adminFeeRoutes(app: FastifyInstance, { config }: AppContext) {
  const { prisma } = app;
  app.addHook('preHandler', requireRole('ADMIN'));

  app.get('/service-fee', async () => {
    const [owners, bills] = await Promise.all([
      prisma.owner.findMany({
        where: { venues: { some: {} } },
        select: { id: true, fullName: true, phone: true, feeFrom: true, venues: { where: { isActive: true }, select: { name: true } } },
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
      }),
      prisma.serviceBill.findMany({
        where: { ...REAL, status: 'OPEN' },
        include: { owner: { select: { id: true, fullName: true, phone: true } } },
        orderBy: [{ month: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return {
      tariff: tariffOf(config),
      thisMonth: monthStart(config).slice(0, 7),
      owners: owners.map(({ feeFrom, venues, ...o }) => ({ ...o, from: feeFrom && monthOf(feeFrom), venues: venues.map((v) => v.name) })),
      bills: bills.map(({ owner, ...b }) => ({ ...presentBill(b), owner })),
    };
  });

  /** From which month an owner pays. Months that have ended stay as they were. */
  app.put('/owners/:id/service-fee', async (req) => {
    const id = idParam(req.params);
    const { from } = FromBody.parse(req.body);
    if (from && !tariffOf(config)) throw Errors.conflict('Set a fee for this installation first');
    if (from && from < monthStart(config).slice(0, 7)) throw Errors.badRequest('A month that has ended cannot be charged');
    if (!(await prisma.owner.findUnique({ where: { id } }))) throw Errors.notFound('Owner');
    await prisma.$transaction(async (tx) => {
      await tx.owner.update({ where: { id }, data: { feeFrom: from && toDbDate(`${from}-01`) } });
      await audit(tx, {
        entityType: 'owner',
        entityId: id,
        action: from ? 'fee_started' : 'fee_stopped',
        actorRole: 'ADMIN',
        actorId: req.user.sub,
        details: { from },
      });
    });
    return { id, from };
  });

  for (const [path, status, action] of [['paid', 'PAID', 'bill_paid'], ['cancel', 'CANCELLED', 'bill_cancelled']] as const) {
    app.post(`/bills/:id/${path}`, async (req) => {
      const id = idParam(req.params);
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.serviceBill.updateMany({ where: { id, status: 'OPEN' }, data: { status, settledAt: new Date() } });
        if (count === 0) throw Errors.notFound('Open bill');
        await audit(tx, { entityType: 'service_bill', entityId: id, action, actorRole: 'ADMIN', actorId: req.user.sub });
      });
      return { id, status };
    });
  }
}
