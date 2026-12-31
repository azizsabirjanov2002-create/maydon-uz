import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.js';
import { blackoutOnDate, clashes, distanceKm, freeStarts, type SlotInput } from '../src/shared/slots.js';
import { addDays, dayOfWeek, formatTime, isDate, minutesUntil, parseTime, toLocal } from '../src/shared/time.js';

const base: SlotInput = {
  date: '2030-06-03',
  open: 480,
  close: 720,
  durationMinutes: 60,
  stepMinutes: 30,
  bufferMinutes: 15,
  bookings: [],
  blackouts: [],
  now: { date: '2030-06-01', minutes: 0 },
  minLeadMinutes: 30,
};
const starts = (over: Partial<SlotInput>) => freeStarts({ ...base, ...over }).map(formatTime);

test('time parsing accepts the clock and nothing else', () => {
  assert.equal(parseTime('08:30'), 510);
  assert.equal(parseTime('24:00'), 1440);
  for (const bad of ['8:30', '24:01', '12:60', '25:00', '', 'ab:cd']) assert.throws(() => parseTime(bad), RangeError);
});

test('dates: real days only, weeks start on Monday, months roll over', () => {
  assert.ok(isDate('2028-02-29'));
  assert.ok(!isDate('2027-02-29'));
  assert.equal(dayOfWeek('2030-06-03'), 0);
  assert.equal(dayOfWeek('2030-06-09'), 6);
  assert.equal(addDays('2030-12-31', 1), '2031-01-01');
});

test('local time does not depend on the server time zone', () => {
  const instant = new Date('2030-06-03T20:30:00Z');
  assert.deepEqual(toLocal(instant, 'Asia/Tashkent'), { date: '2030-06-04', minutes: 90 });
  assert.deepEqual(toLocal(instant, 'America/New_York'), { date: '2030-06-03', minutes: 990 });
  assert.equal(minutesUntil({ date: '2030-06-03', minutes: 1430 }, { date: '2030-06-04', minutes: 10 }), 20);
});

test('an empty day is free from opening to the last start that fits', () => {
  assert.deepEqual(starts({}), ['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00']);
  assert.deepEqual(starts({ durationMinutes: 180 }), ['08:00', '08:30', '09:00']);
});

test('a booking takes its time and the buffer on both sides', () => {
  const booked = { start: 570, end: 630, bufferMinutes: 15 }; // 09:30-10:30
  assert.deepEqual(starts({ bookings: [booked] }), ['08:00', '11:00']);
  assert.ok(clashes({ start: 635, end: 695, bufferMinutes: 15 }, booked));
  assert.ok(!clashes({ start: 645, end: 705, bufferMinutes: 15 }, booked));
});

test('starts that are too soon are left out', () => {
  assert.deepEqual(starts({ now: { date: '2030-06-03', minutes: 601 } }), ['11:00']);
  assert.deepEqual(starts({ now: { date: '2030-06-04', minutes: 0 } }), []);
});

test('a closure that spans days closes each of them correctly', () => {
  const closure = { startAt: new Date('2030-06-02T10:00:00Z'), endAt: new Date('2030-06-04T05:00:00Z') };
  const on = (date: string) => blackoutOnDate(closure, date, 'Asia/Tashkent');
  assert.equal(on('2030-06-01'), null);
  assert.deepEqual(on('2030-06-02'), { start: 900, end: 1440 });
  assert.deepEqual(on('2030-06-03'), { start: 0, end: 1440 });
  assert.deepEqual(on('2030-06-04'), { start: 0, end: 600 });
  assert.equal(on('2030-06-05'), null);
});

test('distance: Samarkand to Tashkent is about 265 km', () => {
  const km = distanceKm(39.6547, 66.9758, 41.3111, 69.2797);
  assert.ok(km > 255 && km < 275, String(km));
});

test('unsafe settings are refused', () => {
  const env = { DATABASE_URL: 'postgresql://x', JWT_SECRET: 'x'.repeat(32) };
  assert.equal(loadConfig(env).TIMEZONE, 'Asia/Tashkent');
  assert.throws(() => loadConfig({ ...env, JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(() => loadConfig({ ...env, NODE_ENV: 'production' }), /SMS_PROVIDER/);
  assert.throws(() => loadConfig({ ...env, TIMEZONE: 'Mars/Olympus' }), /TIMEZONE/);
  assert.throws(() => loadConfig({ ...env, SMS_PROVIDER: 'webhook' }), /SMS_WEBHOOK_URL/);
});
