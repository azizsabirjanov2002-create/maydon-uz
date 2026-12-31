import { toInstant, toMinutes } from './time';
import { settings } from './settings';
import type { Booking } from './types';

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const escape = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');

/** An iCalendar file that phone and desktop calendars open directly. */
export function bookingToIcs(b: Booking): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Maydon//Booking//EN',
    'BEGIN:VEVENT',
    `UID:booking-${b.id}@maydon`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(toInstant(b.date, toMinutes(b.startTime)))}`,
    `DTEND:${stamp(toInstant(b.date, toMinutes(b.endTime)))}`,
    `SUMMARY:${escape(`${b.venue.name}, ${b.field.name}`)}`,
    `LOCATION:${escape(b.venue.address)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escape(settings().siteName)}`,
    'TRIGGER:-PT2H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function downloadIcs(b: Booking) {
  const url = URL.createObjectURL(new Blob([bookingToIcs(b)], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `maydon-${b.date}.ics` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
