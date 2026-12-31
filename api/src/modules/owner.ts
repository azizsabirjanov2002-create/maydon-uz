import type { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { audit } from '../shared/audit.js';
import { requireRole } from '../shared/auth.js';
import { Errors } from '../shared/errors.js';
import { minutesUntil, formatDate, toDbDate, toLocal } from '../shared/time.js';
import { DateString, idParam, OptionalId, Page, Phone, Time } from '../shared/validation.js';
import {
  bookableField,
  bookingInclude,
  BookingStatusFilter,
  CreateBookingBody,
  isOverlapError,
  presentBooking,
} from './bookings.js';
import { presentHours } from './catalog.js';

const VenueBody = z.object({
  name: z.string().trim().min(2).max(300),
  description: z.string().trim().max(2000).nullish(),
  address: z.string().trim().min(5).max(500),
  city: z.string().trim().min(2).max(100),
  district: z.string().trim().max(100).nullish(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  photos: z
    .array(z.string().url().max(1000).refine((u) => /^https?:\/\//.test(u), 'must be an http(s) link'))
    .max(20)
    .default([]),
});

const FieldBody = z.object({
  sportCategoryId: z.number().int().positive(),
  name: z.string().trim().min(1).max(200),
  pricePerHour: z.number().int().min(0).max(1_000_000_000),
  bufferMinutes: z.number().int().min(0).max(120),
  maxBookingHours: z.number().int().min(1).max(24),
  bookingHorizonDays: z.number().int().min(1).max(365),
  cancellationPolicy: z.enum(['SOFT', 'STANDARD', 'STRICT']),
  coverageType: z.enum(['GRASS', 'ARTIFICIAL', 'PARQUET', 'CONCRETE', 'SAND', 'OTHER']).nullable(),
  hasLighting: z.boolean(),
  hasLockerRoom: z.boolean(),
  hasShower: z.boolean(),
  hasParking: z.boolean(),
  isActive: z.boolean(),
});
/** Everything else falls back to the defaults of the database schema. */
const NewFieldBody = FieldBody.partial().required({ sportCategoryId: true, name: true, pricePerHour: true });

const ScheduleBody = z.object({
  days: z
    .array(
      z
        .object({ dayOfWeek: z.number().int().min(0).max(6), openTime: Time, closeTime: Time })
        .refine((d) => d.closeTime > d.openTime, 'closeTime must be after openTime'),
    )
    .max(7)
    .refine((days) => new Set(days.map((d) => d.dayOfWeek)).size === days.length, 'each day may appear once'),
});

const BlackoutBody = z
  .object({
    startAt: z.string().datetime({ offset: true }),
    endAt: z.string().datetime({ offset: true }),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((b) => new Date(b.endAt) > new Date(b.startAt), 'endAt must be after startAt');

/** A booking the owner took by phone or on the spot. */
const ManualBookingBody = CreateBookingBody.extend({
  guestName: z.string().trim().min(2).max(200),
  guestPhone: Phone.optional(),
});

const BookingsQuery = Page.extend({
  fieldId: OptionalId,
  date: DateString.optional(),
  from: DateString.optional(),
  status: BookingStatusFilter,
});

/** A change to any of these sends an approved venue back to moderation. */
const MODERATED_KEYS = ['name', 'description', 'address', 'city', 'district', 'lat', 'lng', 'photos'] as const;

export async function ownerRoutes(app: FastifyInstance, { config }: AppContext) {
  const { prisma } = app;
  app.addHook('preHandler', requireRole('OWNER'));

  async function ownVenue(id: number, ownerId: number) {
    const venue = await prisma.venue.findFirst({ where: { id, ownerId } });
    if (!venue) throw Errors.notFound('Venue');
    return venue;
  }
  async function ownField(id: number, ownerId: number) {
    const field = await prisma.field.findFirst({ where: { id, venue: { ownerId } } });
    if (!field) throw Errors.notFound('Field');
    return field;
  }
  async function checkSport(id: number | undefined) {
    if (id === undefined) return;
    if (!(await prisma.sportCategory.findFirst({ where: { id, isActive: true } }))) {
      throw Errors.notFound('Sport');
    }
  }

  // ── Venues ───────────────────────────────────────────────

  app.get('/venues', async (req) => ({
    venues: await prisma.venue.findMany({
      where: { ownerId: req.user.sub },
      include: { _count: { select: { fields: true } } },
      orderBy: { createdAt: 'desc' },
    }),
  }));

  app.post('/venues', async (req, reply) => {
    const venue = await prisma.venue.create({
      data: { ...VenueBody.parse(req.body), ownerId: req.user.sub },
    });
    return reply.status(201).send({ venue });
  });

  app.get('/venues/:id', async (req) => {
    const venue = await prisma.venue.findFirst({
      where: { id: idParam(req.params), ownerId: req.user.sub },
      include: { fields: { include: { schedules: true, sportCategory: true }, orderBy: { id: 'asc' } } },
    });
    if (!venue) throw Errors.notFound('Venue');
    return {
      venue: {
        ...venue,
        fields: venue.fields.map(({ schedules, ...field }) => ({
          ...field,
          schedule: schedules.sort((a, b) => a.dayOfWeek - b.dayOfWeek).map(presentHours),
        })),
      },
    };
  });

  app.patch('/venues/:id', async (req) => {
    const ownerId = req.user.sub;
    const venue = await ownVenue(idParam(req.params), ownerId);
    const body = VenueBody.partial().parse(req.body);
    const changed = MODERATED_KEYS.filter(
      (key) => body[key] !== undefined && JSON.stringify(body[key]) !== JSON.stringify(venue[key]),
    );
    const sentBack = venue.status === 'APPROVED' && changed.length > 0;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.venue.update({
        where: { id: venue.id },
        data: { ...body, ...(sentBack ? { status: 'UNDER_REVIEW', isActive: false } : {}) },
      });
      if (sentBack) {
        await tx.moderationRequest.create({
          data: { venueId: venue.id, submittedBy: ownerId, status: 'UNDER_REVIEW' },
        });
      }
      if (changed.length > 0) {
        await audit(tx, {
          entityType: 'venue',
          entityId: venue.id,
          action: 'updated',
          actorRole: 'OWNER',
          actorId: ownerId,
          details: { changed: [...changed], sentBack },
        });
      }
      return next;
    });
    return { venue: updated, sentBackToModeration: sentBack };
  });

  app.post('/venues/:id/submit', async (req) => {
    const ownerId = req.user.sub;
    const venue = await ownVenue(idParam(req.params), ownerId);
    const ready = await prisma.field.count({ where: { venueId: venue.id, schedules: { some: {} } } });
    if (ready === 0) throw Errors.badRequest('Add at least one field with opening hours first');

    await prisma.$transaction(async (tx) => {
      const changed = await tx.venue.updateMany({
        where: { id: venue.id, status: { in: ['DRAFT', 'NEEDS_REVISION', 'REJECTED'] } },
        data: { status: 'SUBMITTED' },
      });
      if (changed.count === 0) throw Errors.conflict('Venue is already submitted or approved');
      await tx.moderationRequest.create({ data: { venueId: venue.id, submittedBy: ownerId } });
      await audit(tx, {
        entityType: 'venue',
        entityId: venue.id,
        action: 'submitted',
        actorRole: 'OWNER',
        actorId: ownerId,
      });
    });
    return { id: venue.id, status: 'SUBMITTED' };
  });

  // ── Fields, opening hours, closures ──────────────────────

  app.post('/venues/:id/fields', async (req, reply) => {
    const venue = await ownVenue(idParam(req.params), req.user.sub);
    const body = NewFieldBody.parse(req.body);
    await checkSport(body.sportCategoryId);
    const field = await prisma.field.create({ data: { ...body, venueId: venue.id } });
    return reply.status(201).send({ field });
  });

  app.patch('/fields/:id', async (req) => {
    const field = await ownField(idParam(req.params), req.user.sub);
    const body = FieldBody.partial().parse(req.body);
    await checkSport(body.sportCategoryId);
    return { field: await prisma.field.update({ where: { id: field.id }, data: body }) };
  });

  /** Replaces the whole week. A day that is left out is closed. */
  app.put('/fields/:id/schedule', async (req) => {
    const field = await ownField(idParam(req.params), req.user.sub);
    const { days } = ScheduleBody.parse(req.body);
    await prisma.$transaction([
      prisma.fieldSchedule.deleteMany({ where: { fieldId: field.id } }),
      prisma.fieldSchedule.createMany({
        data: days.map((d) => ({
          fieldId: field.id,
          dayOfWeek: d.dayOfWeek,
          openMinute: d.openTime,
          closeMinute: d.closeTime,
        })),
      }),
    ]);
    const rows = await prisma.fieldSchedule.findMany({
      where: { fieldId: field.id },
      orderBy: { dayOfWeek: 'asc' },
    });
    return { schedule: rows.map(presentHours) };
  });

  app.get('/fields/:id/blackouts', async (req) => {
    const field = await ownField(idParam(req.params), req.user.sub);
    return {
      blackouts: await prisma.blackoutPeriod.findMany({
        where: { fieldId: field.id, endAt: { gt: new Date() } },
        orderBy: { startAt: 'asc' },
      }),
    };
  });

  app.post('/fields/:id/blackouts', async (req, reply) => {
    const field = await ownField(idParam(req.params), req.user.sub);
    const blackout = await prisma.blackoutPeriod.create({
      data: { ...BlackoutBody.parse(req.body), fieldId: field.id },
    });
    return reply.status(201).send({ blackout });
  });

  app.delete('/blackouts/:id', async (req, reply) => {
    const { count } = await prisma.blackoutPeriod.deleteMany({
      where: { id: idParam(req.params), field: { venue: { ownerId: req.user.sub } } },
    });
    if (count === 0) throw Errors.notFound('Closure');
    return reply.status(204).send();
  });

  // ── Bookings ─────────────────────────────────────────────

  app.get('/bookings', async (req) => {
    const { fieldId, date, from, status, limit, offset } = BookingsQuery.parse(req.query);
    const where: Prisma.BookingWhereInput = {
      field: { venue: { ownerId: req.user.sub } },
      fieldId,
      status,
      date: date ? toDbDate(date) : from ? { gte: toDbDate(from) } : undefined,
    };
    const [total, rows] = await Promise.all([
      prisma.booking.count({ where }),
      prisma.booking.findMany({
        where,
        include: bookingInclude,
        orderBy: [{ date: 'asc' }, { startMinute: 'asc' }],
        take: limit,
        skip: offset,
      }),
    ]);
    return { total, bookings: rows.map(presentBooking) };
  });

  /** Goes into the same table, so phone and online bookings cannot collide either. */
  app.post('/bookings', async (req, reply) => {
    const ownerId = req.user.sub;
    const body = ManualBookingBody.parse(req.body);
    const now = toLocal(new Date(), config.TIMEZONE);
    // A walk-in may take a slot that has just begun, hence the negative lead.
    const field = await bookableField(prisma, config, { ...body, now, ownerId, minLead: -30 });
    try {
      const booking = await prisma.$transaction(async (tx) => {
        const created = await tx.booking.create({
          data: {
            fieldId: field.id,
            guestName: body.guestName,
            guestPhone: body.guestPhone,
            date: toDbDate(body.date),
            startMinute: body.startTime,
            endMinute: body.startTime + body.durationMinutes,
            bufferMinutes: field.bufferMinutes,
            totalAmount: Math.round((field.pricePerHour * body.durationMinutes) / 60),
            notes: body.notes,
          },
          include: bookingInclude,
        });
        await audit(tx, {
          entityType: 'booking',
          entityId: created.id,
          action: 'created',
          actorRole: 'OWNER',
          actorId: ownerId,
        });
        return created;
      });
      return reply.status(201).send({ booking: presentBooking(booking) });
    } catch (err) {
      if (isOverlapError(err)) throw Errors.slotTaken();
      throw err;
    }
  });

  app.post('/bookings/:id/no-show', async (req) => {
    const id = idParam(req.params);
    const ownerId = req.user.sub;
    const booking = await prisma.booking.findFirst({ where: { id, field: { venue: { ownerId } } } });
    if (!booking) throw Errors.notFound('Booking');
    const now = toLocal(new Date(), config.TIMEZONE);
    if (minutesUntil(now, { date: formatDate(booking.date), minutes: booking.startMinute }) > 0) {
      throw Errors.badRequest('The booking has not started yet');
    }
    await prisma.$transaction(async (tx) => {
      const changed = await tx.booking.updateMany({
        where: { id, status: { in: ['CONFIRMED', 'COMPLETED'] } },
        data: { status: 'NO_SHOW' },
      });
      if (changed.count === 0) throw Errors.conflict('Only a confirmed or completed booking can be a no-show');
      await audit(tx, {
        entityType: 'booking',
        entityId: id,
        action: 'no_show',
        actorRole: 'OWNER',
        actorId: ownerId,
      });
    });
    return { id, status: 'NO_SHOW' };
  });

  app.get('/dashboard', async (req) => {
    const ownerId = req.user.sub;
    const today = toLocal(new Date(), config.TIMEZONE).date;
    const mine = { field: { venue: { ownerId } } };
    const [todayRows, upcoming, activeFields] = await Promise.all([
      prisma.booking.findMany({
        where: { ...mine, date: toDbDate(today), status: { in: ['CONFIRMED', 'COMPLETED'] } },
        include: bookingInclude,
        orderBy: { startMinute: 'asc' },
      }),
      prisma.booking.count({ where: { ...mine, date: { gt: toDbDate(today) }, status: 'CONFIRMED' } }),
      prisma.field.count({ where: { venue: { ownerId, isActive: true }, isActive: true } }),
    ]);
    return {
      date: today,
      todayAmount: todayRows.reduce((sum, b) => sum + b.totalAmount, 0),
      todayBookings: todayRows.map(presentBooking),
      upcomingCount: upcoming,
      activeFields,
    };
  });
}
