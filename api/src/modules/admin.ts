import type { VenueStatus } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { audit } from '../shared/audit.js';
import { requireRole } from '../shared/auth.js';
import { Errors } from '../shared/errors.js';
import { toDbDate, toLocal } from '../shared/time.js';
import { DateString, idParam, Page } from '../shared/validation.js';
import { bookingInclude, BookingStatusFilter, presentBooking } from './bookings.js';
import { presentHours, presentRules } from './catalog.js';

const OPEN: VenueStatus[] = ['SUBMITTED', 'UNDER_REVIEW'];

const DecisionBody = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED', 'NEEDS_REVISION']),
    note: z.string().trim().max(2000).optional(),
  })
  .refine((b) => b.decision === 'APPROVED' || !!b.note, { path: ['note'], message: 'tell the owner why' });
const VisibilityBody = z.object({ isActive: z.boolean() });
const SportBody = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,50}$/),
  /** By language code. English is what other languages fall back to. */
  names: z
    .record(z.string().regex(/^[a-z]{2,3}$/), z.string().trim().min(2).max(100))
    .refine((n) => !!n.en, 'needs a name in English (en)'),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});
const BookingsQuery = Page.extend({ status: BookingStatusFilter, date: DateString.optional() });

export async function adminRoutes(app: FastifyInstance, { config }: AppContext) {
  const { prisma } = app;
  app.addHook('preHandler', requireRole('ADMIN'));

  /** Venues waiting for a decision, oldest first. */
  app.get('/moderation', async () => {
    const rows = await prisma.moderationRequest.findMany({
      where: { status: { in: OPEN } },
      include: {
        venue: {
          include: { fields: { include: { sportCategory: true, schedules: { orderBy: { dayOfWeek: 'asc' } } } } },
        },
        owner: { select: { id: true, fullName: true, phone: true } },
      },
      orderBy: { submittedAt: 'asc' },
    });
    return {
      requests: rows.map((r) => ({
        ...r,
        venue: {
          ...r.venue,
          fields: r.venue.fields.map(({ schedules, ...f }) => ({
            ...f,
            priceRules: presentRules(f),
            schedule: schedules.map(presentHours),
          })),
        },
      })),
    };
  });

  app.post('/moderation/:id/decision', async (req) => {
    const id = idParam(req.params);
    const { decision, note } = DecisionBody.parse(req.body);
    const request = await prisma.moderationRequest.findUnique({ where: { id } });
    if (!request) throw Errors.notFound('Moderation request');

    await prisma.$transaction(async (tx) => {
      const changed = await tx.moderationRequest.updateMany({
        where: { id, status: { in: OPEN } },
        data: { status: decision, adminNote: note, reviewedAt: new Date(), reviewedBy: req.user.sub },
      });
      if (changed.count === 0) throw Errors.conflict('This request already has a decision');
      await tx.venue.update({
        where: { id: request.venueId },
        data: { status: decision, isActive: decision === 'APPROVED', moderationNote: note ?? null },
      });
      await audit(tx, {
        entityType: 'venue',
        entityId: request.venueId,
        action: decision.toLowerCase(),
        actorRole: 'ADMIN',
        actorId: req.user.sub,
        details: note ? { note } : undefined,
      });
    });
    return { id, venueId: request.venueId, status: decision };
  });

  app.get('/venues', async (req) => {
    const { limit, offset } = Page.parse(req.query);
    const [total, venues] = await Promise.all([
      prisma.venue.count(),
      prisma.venue.findMany({
        include: { owner: { select: { id: true, fullName: true, phone: true } }, _count: { select: { fields: true } } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
    ]);
    return { total, venues };
  });

  /** Hides an approved venue from search, or shows it again. */
  app.post('/venues/:id/visibility', async (req) => {
    const id = idParam(req.params);
    const { isActive } = VisibilityBody.parse(req.body);
    if (!(await prisma.venue.findUnique({ where: { id } }))) throw Errors.notFound('Venue');
    await prisma.$transaction(async (tx) => {
      const changed = await tx.venue.updateMany({ where: { id, status: 'APPROVED' }, data: { isActive } });
      if (changed.count === 0) throw Errors.conflict('Only an approved venue can be shown or hidden');
      await audit(tx, {
        entityType: 'venue',
        entityId: id,
        action: isActive ? 'shown' : 'hidden',
        actorRole: 'ADMIN',
        actorId: req.user.sub,
      });
    });
    return { id, isActive };
  });

  app.get('/bookings', async (req) => {
    const { status, date, limit, offset } = BookingsQuery.parse(req.query);
    const where = { status, date: date ? toDbDate(date) : undefined };
    const [total, rows] = await Promise.all([
      prisma.booking.count({ where }),
      prisma.booking.findMany({ where, include: bookingInclude, orderBy: { id: 'desc' }, take: limit, skip: offset }),
    ]);
    return { total, bookings: rows.map(presentBooking) };
  });

  app.get('/stats', async () => {
    const today = toDbDate(toLocal(new Date(), config.TIMEZONE).date);
    const [users, owners, activeVenues, waiting, bookings, bookingsToday] = await Promise.all([
      prisma.user.count(),
      prisma.owner.count(),
      prisma.venue.count({ where: { isActive: true } }),
      prisma.moderationRequest.count({ where: { status: { in: OPEN } } }),
      prisma.booking.count(),
      prisma.booking.count({ where: { date: today, status: { in: ['CONFIRMED', 'COMPLETED'] } } }),
    ]);
    return { users, owners, activeVenues, waiting, bookings, bookingsToday };
  });

  app.post('/sports', async (req, reply) => {
    const body = SportBody.parse(req.body);
    if (await prisma.sportCategory.findUnique({ where: { slug: body.slug } })) {
      throw Errors.conflict('A sport with this slug exists');
    }
    return reply.status(201).send({ sport: await prisma.sportCategory.create({ data: body }) });
  });

  app.patch('/sports/:id', async (req) => {
    const id = idParam(req.params);
    const data = SportBody.omit({ slug: true }).partial().parse(req.body);
    if (!(await prisma.sportCategory.findUnique({ where: { id } }))) throw Errors.notFound('Sport');
    return { sport: await prisma.sportCategory.update({ where: { id }, data }) };
  });
}
