import { type BookingStatus, type CancellationPolicy, Prisma, type PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import type { Config } from '../config.js';
import { audit } from '../shared/audit.js';
import { requireRole, type Role } from '../shared/auth.js';
import { Errors } from '../shared/errors.js';
import { priceOf } from '../shared/prices.js';
import { blackoutOnDate, clashes, overlaps } from '../shared/slots.js';
import {
  addDays,
  dayOfWeek,
  daysBetween,
  formatDate,
  formatTime,
  type LocalMoment,
  minutesUntil,
  toDbDate,
  toLocal,
} from '../shared/time.js';
import { DateString, Duration, idParam, Page, Time } from '../shared/validation.js';
import { openPayment, planRefunds, releaseUnpaid, sendRefunds, takesOnline } from './payments.js';

const FREE_CANCELLATION_HOURS: Record<CancellationPolicy, number> = { SOFT: 1, STANDARD: 3, STRICT: 24 };

/** These hold their time. The first two migrations say the same to the database. */
export const HOLDING = ['AWAITING_PAYMENT', 'CONFIRMED', 'COMPLETED'] as const satisfies BookingStatus[];

export const CreateBookingBody = z.object({
  fieldId: z.number().int().positive(),
  date: DateString,
  startTime: Time,
  durationMinutes: Duration,
  notes: z.string().trim().max(500).optional(),
});
export const BookingStatusFilter = z.enum(['AWAITING_PAYMENT', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']).optional();
const PlayerBookingBody = CreateBookingBody.extend({ payOnline: z.boolean().default(false) });
const CancelBody = z.object({ following: z.boolean().default(false) }).default({ following: false });
const MyQuery = Page.extend({ status: BookingStatusFilter });

export const bookingInclude = {
  field: {
    select: {
      id: true,
      name: true,
      cancellationPolicy: true,
      venue: { select: { id: true, name: true, address: true, ownerId: true } },
    },
  },
  user: { select: { id: true, fullName: true, phone: true } },
  payments: { select: { amount: true, status: true }, orderBy: { id: 'desc' } },
} satisfies Prisma.BookingInclude;

type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

export function presentBooking(b: BookingRow) {
  const { ownerId: _ownerId, ...venue } = b.field.venue;
  const paid = b.payments.find((p) => p.status === 'PAID');
  const refund = b.payments.find((p) => p.status === 'REFUND_PENDING' || p.status === 'REFUNDED');
  return {
    id: b.id,
    status: b.status,
    date: formatDate(b.date),
    startTime: formatTime(b.startMinute),
    endTime: formatTime(b.endMinute),
    durationMinutes: b.endMinute - b.startMinute,
    totalAmount: b.totalAmount,
    paidAmount: paid?.amount ?? 0,
    refundedAmount: refund?.amount ?? 0,
    /** Promised, but not on its way yet */
    refundPending: refund?.status === 'REFUND_PENDING',
    expiresAt: b.status === 'AWAITING_PAYMENT' ? b.expiresAt : null,
    seriesId: b.seriesId,
    notes: b.notes,
    cancelledBy: b.cancelledBy,
    createdAt: b.createdAt,
    field: { id: b.field.id, name: b.field.name },
    venue,
    source: b.user ? ('ONLINE' as const) : ('OWNER' as const),
    customer: { fullName: b.user?.fullName ?? b.guestName, phone: b.user?.phone ?? b.guestPhone },
    freeCancellationHours: FREE_CANCELLATION_HOURS[b.field.cancellationPolicy],
  };
}

/** The constraint from the first migration refused the row. */
export function isOverlapError(err: unknown): boolean {
  return (
    (err instanceof Prisma.PrismaClientUnknownRequestError || err instanceof Prisma.PrismaClientKnownRequestError) &&
    err.message.includes('no_overlapping_bookings')
  );
}

/** Loads the field and checks every rule that does not depend on other bookings. */
export async function bookableField(
  prisma: PrismaClient,
  config: Config,
  wanted: {
    fieldId: number;
    date: string;
    startTime: number;
    durationMinutes: number;
    now: LocalMoment;
    minLead: number;
    ownerId?: number;
    /** An owner may plan a whole season, whatever players are allowed */
    anyDate?: boolean;
  },
) {
  const { date, now } = wanted;
  const range = { start: wanted.startTime, end: wanted.startTime + wanted.durationMinutes };
  const field = await prisma.field.findFirst({
    where: {
      id: wanted.fieldId,
      isActive: true,
      venue: wanted.ownerId === undefined ? { status: 'APPROVED', isActive: true } : { ownerId: wanted.ownerId },
    },
    include: {
      venue: { select: { ownerId: true } },
      schedules: { where: { dayOfWeek: dayOfWeek(date) } },
      blackouts: {
        where: { startAt: { lt: toDbDate(addDays(date, 2)) }, endAt: { gt: toDbDate(addDays(date, -1)) } },
      },
    },
  });
  if (!field) throw Errors.notFound('Field');

  if (minutesUntil(now, { date, minutes: range.start }) < wanted.minLead) throw Errors.tooSoon(wanted.minLead);
  if (!wanted.anyDate && daysBetween(now.date, date) > field.bookingHorizonDays) throw Errors.tooFar(field.bookingHorizonDays);
  if (wanted.durationMinutes > field.maxBookingHours * 60) throw Errors.tooLong(field.maxBookingHours);

  const hours = field.schedules[0];
  if (!hours || range.start < hours.openMinute || range.end > hours.closeMinute) throw Errors.outsideSchedule();

  const closed = field.blackouts
    .map((b) => blackoutOnDate(b, date, config.TIMEZONE))
    .some((r) => r !== null && overlaps(range, r));
  if (closed) throw Errors.blackout();
  return field;
}

export async function bookingRoutes(app: FastifyInstance, { config, payments }: AppContext) {
  const { prisma } = app;

  app.post('/', { preHandler: requireRole('USER') }, async (req, reply) => {
    const body = PlayerBookingBody.parse(req.body);
    const userId = req.user.sub;
    const start = body.startTime;
    const end = start + body.durationMinutes;
    const now = toLocal(new Date(), config.TIMEZONE);
    const field = await bookableField(prisma, config, { ...body, now, minLead: config.MIN_LEAD_MINUTES });

    const totalAmount = priceOf(field, dayOfWeek(body.date), start, body.durationMinutes);
    const online = await takesOnline(prisma, payments, field.venue.ownerId);
    if (body.payOnline && !online) throw Errors.badRequest('This venue does not take online payments');
    // A free game needs no payment, even where paying is a must. Neither does a venue that
    // has not connected an account yet: people pay there as usual.
    const pays = online && totalAmount > 0 && (config.PAYMENT_REQUIRED || body.payOnline);
    await releaseUnpaid(prisma, field.id);

    let booking: BookingRow;
    try {
      booking = await prisma.$transaction(async (tx) => {
        // Locking the user makes parallel bookings by one person take turns,
        // so the limit on active bookings cannot be passed.
        const [user] = await tx.$queryRaw<{ is_active: boolean; is_phone_verified: boolean }[]>`
          SELECT is_active, is_phone_verified FROM users WHERE id = ${userId} FOR UPDATE`;
        if (!user?.is_active) throw Errors.unauthorized();
        if (!user.is_phone_verified) throw Errors.phoneNotVerified();

        const active = await tx.booking.count({
          where: {
            userId,
            status: { in: ['CONFIRMED', 'AWAITING_PAYMENT'] },
            OR: [
              { date: { gt: toDbDate(now.date) } },
              { date: toDbDate(now.date), endMinute: { gt: now.minutes } },
            ],
          },
        });
        if (active >= config.MAX_ACTIVE_BOOKINGS_PER_USER) {
          throw Errors.bookingLimit(config.MAX_ACTIVE_BOOKINGS_PER_USER);
        }

        // A quick answer for the usual case. The constraint is what guarantees it.
        const sameDay = await tx.booking.findMany({
          where: { fieldId: field.id, date: toDbDate(body.date), status: { in: [...HOLDING] } },
        });
        const wanted = { start, end, bufferMinutes: field.bufferMinutes };
        const taken = sameDay.some((b) =>
          clashes(wanted, { start: b.startMinute, end: b.endMinute, bufferMinutes: b.bufferMinutes }),
        );
        if (taken) throw Errors.slotTaken();

        const created = await tx.booking.create({
          data: {
            fieldId: field.id,
            userId,
            date: toDbDate(body.date),
            startMinute: start,
            endMinute: end,
            bufferMinutes: field.bufferMinutes,
            totalAmount,
            notes: body.notes,
            ...(pays && {
              status: 'AWAITING_PAYMENT',
              expiresAt: new Date(Date.now() + config.PAYMENT_HOLD_MINUTES * 60_000),
            }),
          },
          include: bookingInclude,
        });
        await audit(tx, {
          entityType: 'booking',
          entityId: created.id,
          action: 'created',
          actorRole: 'USER',
          actorId: userId,
        });
        return created;
      });
    } catch (err) {
      if (isOverlapError(err)) throw Errors.slotTaken();
      throw err;
    }
    if (!pays) return reply.status(201).send({ booking: presentBooking(booking), payment: null });
    try {
      return reply.status(201).send({ booking: presentBooking(booking), payment: await payFor(booking) });
    } catch (err) {
      req.log.error({ err }, 'payment was not opened');
      await prisma.booking.updateMany({
        where: { id: booking.id, status: 'AWAITING_PAYMENT' },
        data: { status: 'CANCELLED', cancelledBy: 'SYSTEM' },
      });
      throw Errors.paymentUnavailable();
    }
  });

  const payFor = (b: BookingRow) =>
    openPayment(prisma, config, payments!, {
      id: b.id,
      ownerId: b.field.venue.ownerId,
      totalAmount: b.totalAmount,
      expiresAt: b.expiresAt!,
      description: `${b.field.venue.name}, ${b.field.name}, ${formatDate(b.date)} ${formatTime(b.startMinute)}`,
    });

  /** The payment page again, for a player who closed it. */
  app.post('/:id/pay', { preHandler: requireRole('USER') }, async (req) => {
    const booking = await visibleBooking(idParam(req.params), 'USER', req.user.sub);
    if (!payments || booking.status !== 'AWAITING_PAYMENT' || booking.expiresAt! <= new Date()) {
      throw Errors.conflict('This booking does not wait for a payment');
    }
    try {
      return { payment: await payFor(booking) };
    } catch (err) {
      req.log.error({ err }, 'payment was not opened');
      throw Errors.paymentUnavailable();
    }
  });

  app.get('/my', { preHandler: requireRole('USER') }, async (req) => {
    const { status, limit, offset } = MyQuery.parse(req.query);
    const where = { userId: req.user.sub, status };
    const [total, rows] = await Promise.all([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        include: bookingInclude,
        orderBy: [{ date: 'desc' }, { startMinute: 'desc' }],
        take: limit,
        skip: offset,
      }),
    ]);
    return { total, bookings: rows.map(presentBooking) };
  });

  /** The booking, if this person may see it. Others get the same 404 as for no booking. */
  async function visibleBooking(id: number, role: Role, accountId: number): Promise<BookingRow> {
    const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
    const allowed =
      booking &&
      (role === 'ADMIN' ||
        (role === 'USER' && booking.userId === accountId) ||
        (role === 'OWNER' && booking.field.venue.ownerId === accountId));
    if (!allowed) throw Errors.notFound('Booking');
    return booking;
  }

  const anyone = { preHandler: requireRole('USER', 'OWNER', 'ADMIN') };

  app.get('/:id', anyone, async (req) => ({
    booking: presentBooking(await visibleBooking(idParam(req.params), req.user.role, req.user.sub)),
  }));

  app.post('/:id/cancel', anyone, async (req) => {
    const { role, sub } = req.user;
    const { following } = CancelBody.parse(req.body ?? undefined);
    const booking = await visibleBooking(idParam(req.params), role, sub);
    const now = toLocal(new Date(), config.TIMEZONE);
    const lead = minutesUntil(now, { date: formatDate(booking.date), minutes: booking.startMinute });
    if (lead <= 0) throw Errors.cancelNotAllowed();

    const isLate = role === 'USER' && lead < FREE_CANCELLATION_HOURS[booking.field.cancellationPolicy] * 60;
    const cancelled = await prisma.$transaction(async (tx) => {
      const where: Prisma.BookingWhereInput = {
        // Locked by the update below: a second, parallel cancel finds nothing left to change.
        status: { in: ['CONFIRMED', 'AWAITING_PAYMENT'] },
        ...(following && booking.seriesId
          ? { seriesId: booking.seriesId, date: { gte: booking.date } }
          : { id: booking.id }),
      };
      const changed = await tx.booking.updateManyAndReturn({
        where,
        data: { status: 'CANCELLED', cancelledBy: role },
        select: { id: true },
      });
      if (changed.length === 0) throw Errors.cancelNotAllowed();
      const ids = changed.map((b) => b.id);
      // A late cancel costs the player what was paid. When the venue cancels, everything goes back.
      const refunds = isLate ? 0 : (await planRefunds(tx, ids)).count;
      for (const id of ids) {
        await audit(tx, {
          entityType: 'booking',
          entityId: id,
          action: 'cancelled',
          actorRole: role,
          actorId: sub,
          details: { isLate },
        });
      }
      return { count: ids.length, refunds };
    });
    if (cancelled.refunds > 0) await sendRefunds(prisma, config, payments, req.log);
    return { id: booking.id, status: 'CANCELLED', cancelledBy: role, isLate, cancelledCount: cancelled.count };
  });
}

/** Marks confirmed bookings whose time has passed as completed. Safe to run anywhere, any time. */
export async function completePastBookings(prisma: PrismaClient, timeZone: string): Promise<number> {
  const now = toLocal(new Date(), timeZone);
  const today = toDbDate(now.date);
  const { count } = await prisma.booking.updateMany({
    where: {
      status: 'CONFIRMED',
      OR: [{ date: { lt: today } }, { date: today, endMinute: { lte: now.minutes } }],
    },
    data: { status: 'COMPLETED' },
  });
  return count;
}
