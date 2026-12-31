export const TIMEZONE = process.env.NEXT_PUBLIC_TIMEZONE || 'Asia/Tashkent';

/** What the clock at the venues shows now, whatever zone the visitor is in. */
export function venueNow(at: Date = new Date()): { date: string; minutes: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

export function addDays(date: string, n: number): string {
  return new Date(utc(date).getTime() + n * 86_400_000).toISOString().slice(0, 10);
}
export const isDate = (v: string | null): v is string =>
  !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(utc(v).getTime());
/** 0 = Monday ... 6 = Sunday */
export const weekday = (date: string) => (utc(date).getUTCDay() + 6) % 7;
export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** The instant at which the venues' clock shows this date and time. */
export function toInstant(date: string, minutes: number): Date {
  const wanted = utc(date).getTime() + minutes * 60_000;
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const shown = venueNow(new Date(guess));
    guess += wanted - (utc(shown.date).getTime() + shown.minutes * 60_000);
  }
  return new Date(guess);
}
