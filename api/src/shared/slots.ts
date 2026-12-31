import { type LocalMoment, MINUTES_PER_DAY, minutesUntil, toLocal } from './time.js';

export interface Range {
  start: number;
  end: number;
}

export interface BookedRange extends Range {
  bufferMinutes: number;
}

export interface SlotInput {
  date: string;
  open: number;
  close: number;
  durationMinutes: number;
  stepMinutes: number;
  bufferMinutes: number;
  bookings: BookedRange[];
  blackouts: Range[];
  now: LocalMoment;
  minLeadMinutes: number;
}

/** Half-open ranges: 10:00-11:00 and 11:00-12:00 do not overlap. */
export function overlaps(a: Range, b: Range): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Same rule as the database constraint: every booking also holds the buffer
 * after it, so two bookings are always at least one buffer apart.
 */
export function clashes(wanted: BookedRange, existing: BookedRange): boolean {
  return overlaps(
    { start: wanted.start, end: wanted.end + wanted.bufferMinutes },
    { start: existing.start, end: existing.end + existing.bufferMinutes },
  );
}

/** Start times at which a booking of the given length would be accepted. */
export function freeStarts(input: SlotInput): number[] {
  const starts: number[] = [];
  for (let start = input.open; start + input.durationMinutes <= input.close; start += input.stepMinutes) {
    const wanted = { start, end: start + input.durationMinutes, bufferMinutes: input.bufferMinutes };
    const lead = minutesUntil(input.now, { date: input.date, minutes: start });
    if (lead < input.minLeadMinutes) continue;
    if (input.bookings.some((b) => clashes(wanted, b))) continue;
    if (input.blackouts.some((b) => overlaps(wanted, b))) continue;
    starts.push(start);
  }
  return starts;
}

/** The part of a closure that falls on `date`, or null. Closures may span days. */
export function blackoutOnDate(
  blackout: { startAt: Date; endAt: Date },
  date: string,
  timeZone: string,
): Range | null {
  const from = toLocal(blackout.startAt, timeZone);
  const to = toLocal(blackout.endAt, timeZone);
  if (from.date > date || to.date < date) return null;
  const range = {
    start: from.date < date ? 0 : from.minutes,
    end: to.date > date ? MINUTES_PER_DAY : to.minutes,
  };
  return range.end > range.start ? range : null;
}

/** Straight-line distance in kilometres. */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}
