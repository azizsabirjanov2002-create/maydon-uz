/**
 * Bookings and opening hours are wall-clock times in one configured time zone.
 * Dates travel as "YYYY-MM-DD", times as minutes since midnight. The time zone
 * of the server itself never matters.
 */

export const MINUTES_PER_DAY = 24 * 60;
const MS_PER_DAY = 86_400_000;

export interface LocalMoment {
  date: string;
  minutes: number;
}

/** "08:30" -> 510. "24:00" is allowed as a closing time. */
export function parseTime(time: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  if (!match || Number(match[2]) > 59 || minutes > MINUTES_PER_DAY) {
    throw new RangeError(`Invalid time: ${time}`);
  }
  return minutes;
}

export function formatTime(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/** True only for real calendar dates, so 2026-02-30 is rejected. */
export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && formatDate(d) === value;
}

/** The form PostgreSQL DATE columns take in Prisma: midnight UTC. */
export function toDbDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function formatDate(dbDate: Date): string {
  return dbDate.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return formatDate(new Date(toDbDate(date).getTime() + days * MS_PER_DAY));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toDbDate(to).getTime() - toDbDate(from).getTime()) / MS_PER_DAY);
}

/** 0 = Monday ... 6 = Sunday */
export function dayOfWeek(date: string): number {
  return (toDbDate(date).getUTCDay() + 6) % 7;
}

/** What the clock on the wall shows in `timeZone` at `instant`. */
export function toLocal(instant: Date, timeZone: string): LocalMoment {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** Wall-clock minutes from `from` to `to`. Negative when `to` is earlier. */
export function minutesUntil(from: LocalMoment, to: LocalMoment): number {
  return daysBetween(from.date, to.date) * MINUTES_PER_DAY + to.minutes - from.minutes;
}
