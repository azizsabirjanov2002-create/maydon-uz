import type { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { getCountryCallingCode } from 'libphonenumber-js';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { Errors } from '../shared/errors.js';
import { priceOf, rulesOf } from '../shared/prices.js';
import { blackoutOnDate, distanceKm, freeStarts } from '../shared/slots.js';
import { addDays, dayOfWeek, daysBetween, formatTime, toDbDate, toLocal } from '../shared/time.js';
import { DateString, Duration, idParam } from '../shared/validation.js';
import { tariffOf } from './fees.js';
import { takesOnline } from './payments.js';

const MAX_RADIUS_M = 20_000;
const SLOT_STEP_MINUTES = 30;

const SearchQuery = z.object({
  sportId: z.coerce.number().int().positive(),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  date: DateString,
  durationMinutes: Duration.default(60),
  radius: z.coerce.number().int().min(500).max(MAX_RADIUS_M).default(5000),
  sort: z.enum(['distance', 'price', 'earliest']).default('distance'),
});
const SlotsQuery = z.object({ date: DateString, durationMinutes: Duration.default(60) });

/** What is needed to work out the free slots of a field on one date. */
function dayInclude(date: string) {
  return {
    schedules: { where: { dayOfWeek: dayOfWeek(date) } },
    // One day of margin on each side covers every time zone.
    blackouts: {
      where: { startAt: { lt: toDbDate(addDays(date, 2)) }, endAt: { gt: toDbDate(addDays(date, -1)) } },
    },
    bookings: {
      where: {
        date: toDbDate(date),
        OR: [
          { status: { in: ['CONFIRMED', 'COMPLETED'] } },
          { status: 'AWAITING_PAYMENT', expiresAt: { gt: new Date() } },
        ],
      },
      select: { startMinute: true, endMinute: true, bufferMinutes: true },
    },
  } satisfies Prisma.FieldInclude;
}

type FieldOnDay = Prisma.FieldGetPayload<{ include: ReturnType<typeof dayInclude> }>;

export async function catalogRoutes(app: FastifyInstance, { config, payments }: AppContext) {
  const { prisma } = app;

  /** What the web app has to know about this installation. */
  app.get('/config', async () => ({
    siteName: config.SITE_NAME,
    timeZone: config.TIMEZONE,
    currency: config.CURRENCY,
    currencyDecimals: config.CURRENCY_DECIMALS,
    callingCode: config.COUNTRY ? `+${getCountryCallingCode(config.COUNTRY)}` : null,
    languages: config.LANGUAGES,
    mapCenter: config.MAP_CENTER,
    payment: payments && {
      perOwner: payments.perOwner,
      required: config.PAYMENT_REQUIRED,
      depositPercent: config.DEPOSIT_PERCENT,
      holdMinutes: config.PAYMENT_HOLD_MINUTES,
    },
    /** Do owners pay for the service here? */
    serviceFee: tariffOf(config) !== null,
  }));

  /** Cities that have venues, the busiest first, each with the middle of its venues. */
  app.get('/places', async () => {
    const venues = await prisma.venue.findMany({
      where: { status: 'APPROVED', isActive: true },
      select: { city: true, lat: true, lng: true },
      orderBy: { id: 'asc' },
    });
    const places = new Map<string, { name: string; lat: number; lng: number; venues: number }>();
    for (const v of venues) {
      const key = v.city.trim().toLowerCase();
      const p = places.get(key) ?? { name: v.city.trim(), lat: 0, lng: 0, venues: 0 };
      p.lat += (v.lat - p.lat) / (p.venues + 1);
      p.lng += (v.lng - p.lng) / (p.venues + 1);
      p.venues++;
      places.set(key, p);
    }
    return { places: [...places.values()].sort((a, b) => b.venues - a.venues) };
  });

  function slotsOf(field: FieldOnDay, date: string, durationMinutes: number) {
    const now = toLocal(new Date(), config.TIMEZONE);
    const hours = field.schedules[0];
    if (!hours) return [];
    if (daysBetween(now.date, date) > field.bookingHorizonDays) return [];
    if (durationMinutes > field.maxBookingHours * 60) return [];
    return freeStarts({
      date,
      open: hours.openMinute,
      close: hours.closeMinute,
      durationMinutes,
      stepMinutes: SLOT_STEP_MINUTES,
      bufferMinutes: field.bufferMinutes,
      bookings: field.bookings.map((b) => ({
        start: b.startMinute,
        end: b.endMinute,
        bufferMinutes: b.bufferMinutes,
      })),
      blackouts: field.blackouts
        .map((b) => blackoutOnDate(b, date, config.TIMEZONE))
        .filter((r) => r !== null),
      now,
      minLeadMinutes: config.MIN_LEAD_MINUTES,
    }).map((start) => ({
      startTime: formatTime(start),
      endTime: formatTime(start + durationMinutes),
      price: priceOf(field, dayOfWeek(date), start, durationMinutes),
    }));
  }

  app.get('/sports', async () => ({
    sports: await prisma.sportCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      select: { id: true, slug: true, names: true },
    }),
  }));

  /** Venues with free time near a point. Widens the circle until something is found. */
  app.get('/search', async (req) => {
    const q = SearchQuery.parse(req.query);
    // A bounding box lets the index do the rough cut before exact distances.
    const dLat = MAX_RADIUS_M / 1000 / 110.5;
    const dLng = dLat / Math.max(0.01, Math.cos((q.lat * Math.PI) / 180));

    const venues = await prisma.venue.findMany({
      where: {
        status: 'APPROVED',
        isActive: true,
        lat: { gte: q.lat - dLat, lte: q.lat + dLat },
        lng: { gte: q.lng - dLng, lte: q.lng + dLng },
        fields: { some: { sportCategoryId: q.sportId, isActive: true } },
      },
      include: {
        fields: {
          where: { sportCategoryId: q.sportId, isActive: true },
          include: dayInclude(q.date),
          orderBy: { id: 'asc' },
        },
      },
    });

    const available = venues.flatMap((venue) => {
      const fields = venue.fields.flatMap((field) => {
        const slots = slotsOf(field, q.date, q.durationMinutes);
        return slots.length > 0
          ? [{ id: field.id, name: field.name, coverageType: field.coverageType, slots }]
          : [];
      });
      if (fields.length === 0) return [];
      return [
        {
          venue: {
            id: venue.id,
            name: venue.name,
            address: venue.address,
            city: venue.city,
            district: venue.district,
            lat: venue.lat,
            lng: venue.lng,
            photos: venue.photos,
          },
          distanceKm: Math.round(distanceKm(q.lat, q.lng, venue.lat, venue.lng) * 10) / 10,
          // The cheapest price among the times that are really free
          minPrice: Math.min(...fields.flatMap((f) => f.slots.map((s) => s.price))),
          earliestSlot: fields.map((f) => f.slots[0]!.startTime).sort()[0]!,
          fields,
        },
      ];
    });

    let radius = q.radius;
    let results = available.filter((r) => r.distanceKm * 1000 <= radius);
    while (results.length === 0 && radius < MAX_RADIUS_M) {
      radius = Math.min(MAX_RADIUS_M, radius * 2);
      results = available.filter((r) => r.distanceKm * 1000 <= radius);
    }

    results.sort((a, b) => {
      if (q.sort === 'price') return a.minPrice - b.minPrice;
      if (q.sort === 'earliest') return a.earliestSlot.localeCompare(b.earliestSlot);
      return a.distanceKm - b.distanceKm;
    });
    return { date: q.date, durationMinutes: q.durationMinutes, radius, total: results.length, results };
  });

  app.get('/venues/:id', async (req) => {
    const venue = await prisma.venue.findFirst({
      where: { id: idParam(req.params), status: 'APPROVED', isActive: true },
      select: {
        id: true,
        ownerId: true,
        name: true,
        description: true,
        address: true,
        city: true,
        district: true,
        lat: true,
        lng: true,
        photos: true,
        fields: {
          where: { isActive: true },
          orderBy: { id: 'asc' },
          include: { sportCategory: true, schedules: { orderBy: { dayOfWeek: 'asc' } } },
        },
      },
    });
    if (!venue) throw Errors.notFound('Venue');
    const { ownerId, ...shown } = venue;
    return {
      venue: {
        ...shown,
        paysOnline: await takesOnline(prisma, payments, ownerId),
        fields: venue.fields.map(({ schedules, ...field }) => ({
          ...field,
          priceRules: presentRules(field),
          schedule: schedules.map(presentHours),
        })),
      },
    };
  });

  app.get('/fields/:id/slots', async (req) => {
    const id = idParam(req.params);
    const { date, durationMinutes } = SlotsQuery.parse(req.query);
    const field = await prisma.field.findFirst({
      where: { id, isActive: true, venue: { status: 'APPROVED', isActive: true } },
      include: dayInclude(date),
    });
    if (!field) throw Errors.notFound('Field');
    return {
      fieldId: id,
      date,
      durationMinutes,
      isClosed: field.schedules.length === 0,
      slots: slotsOf(field, date, durationMinutes),
    };
  });
}

export function presentHours(row: { dayOfWeek: number; openMinute: number; closeMinute: number }) {
  return {
    dayOfWeek: row.dayOfWeek,
    openTime: formatTime(row.openMinute),
    closeTime: formatTime(row.closeMinute),
  };
}

export function presentRules(field: { priceRules: unknown }) {
  return rulesOf(field).map((r) => ({ ...r, from: formatTime(r.from), to: formatTime(r.to) }));
}
