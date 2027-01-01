import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.js';
import { PaymeProvider } from '../src/providers/payme.js';
import { loadPayments } from '../src/shared/payments.js';
import { messagesIn } from '../src/shared/messages.js';
import { priceOf, PriceRulesBody } from '../src/shared/prices.js';
import { phone } from '../src/shared/validation.js';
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

const env = {
  DATABASE_URL: 'postgresql://x',
  JWT_SECRET: 'x'.repeat(32),
  TIMEZONE: 'Europe/Berlin',
  CURRENCY: 'eur',
  MAP_CENTER: '52.52, 13.405',
};

test('settings: any country works, and nothing about the place is guessed', () => {
  const berlin = loadConfig(env);
  assert.deepEqual(berlin.MAP_CENTER, { lat: 52.52, lng: 13.405 });
  assert.equal(berlin.CURRENCY, 'EUR');
  assert.equal(berlin.CURRENCY_DECIMALS, 2);
  assert.equal(berlin.COUNTRY, undefined);
  assert.deepEqual(berlin.CORS_ORIGINS, [berlin.PUBLIC_URL]);
  assert.equal(loadConfig({ ...env, CURRENCY: 'JPY' }).CURRENCY_DECIMALS, 0);
  assert.equal(loadConfig({ ...env, CURRENCY: 'UZS', CURRENCY_DECIMALS: '0' }).CURRENCY_DECIMALS, 0);
  assert.equal(loadConfig({ ...env, CURRENCY_DECIMALS: '', COUNTRY: '' }).CURRENCY_DECIMALS, 2, 'an empty line is no value');
  assert.throws(() => loadConfig({ DATABASE_URL: 'x', JWT_SECRET: env.JWT_SECRET }), /TIMEZONE.*\n.*CURRENCY.*\n.*MAP_CENTER/);
  assert.throws(() => loadConfig({ ...env, CURRENCY: 'ABC' }), /CURRENCY/);
  assert.throws(() => loadConfig({ ...env, COUNTRY: 'XX' }), /COUNTRY/);
  assert.throws(() => loadConfig({ ...env, MAP_CENTER: '52.52' }), /MAP_CENTER/);
  assert.throws(() => loadConfig({ ...env, MAP_CENTER: '152,13' }), /MAP_CENTER/);
});

test('unsafe settings are refused', () => {
  assert.throws(() => loadConfig({ ...env, JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(() => loadConfig({ ...env, NODE_ENV: 'production' }), /SMS_PROVIDER/);
  assert.throws(() => loadConfig({ ...env, NODE_ENV: 'production', PAYMENTS: 'test' }), /PAYMENTS/);
  assert.throws(() => loadConfig({ ...env, PAYMENT_REQUIRED: 'true' }), /PAYMENT_REQUIRED/);
  assert.throws(() => loadConfig({ ...env, TIMEZONE: 'Mars/Olympus' }), /TIMEZONE/);
  assert.throws(() => loadConfig({ ...env, SMS_PROVIDER: 'webhook' }), /SMS_WEBHOOK_URL/);
});

test('phone numbers: one form for all, local ones where the country is known', () => {
  assert.equal(phone().parse('+998 90 123-45-67'), '+998901234567');
  assert.equal(phone('DE').parse('030 1234567'), '+49301234567');
  assert.equal(phone('DE').parse('+998901234567'), '+998901234567', 'guests from abroad are welcome');
  assert.equal(phone('UZ').parse('90 123 45 67'), '+998901234567');
  assert.ok(!phone().safeParse('030 1234567').success);
  assert.ok(!phone('DE').safeParse('12').success);
  assert.ok(!phone('DE').safeParse('call me').success);
});

test('prices: special hours count by the half hour, the rest costs the usual price', () => {
  const field = {
    pricePerHour: 1000,
    priceRules: [
      { days: [0, 4], from: 1080, to: 1320, pricePerHour: 2000 },
      { days: [5, 6], from: 0, to: 1440, pricePerHour: 1500 },
    ],
  };
  assert.equal(priceOf(field, 0, 600, 60), 1000);
  assert.equal(priceOf(field, 0, 1080, 90), 3000);
  assert.equal(priceOf(field, 0, 1050, 60), 1500, 'half before, half after the change');
  assert.equal(priceOf(field, 1, 1080, 60), 1000, 'another day');
  assert.equal(priceOf(field, 6, 600, 120), 3000);
  assert.equal(priceOf({ pricePerHour: 1001, priceRules: [] }, 0, 600, 90), 1502, 'rounded once, at the end');

  const rule = { days: [0], from: '18:00', to: '22:00', pricePerHour: 1 };
  assert.ok(PriceRulesBody.safeParse({ rules: [rule, { ...rule, days: [1] }] }).success);
  assert.ok(!PriceRulesBody.safeParse({ rules: [rule, { ...rule, from: '21:00', to: '23:00' }] }).success);
  assert.ok(!PriceRulesBody.safeParse({ rules: [{ ...rule, to: '17:00' }] }).success);
});

test('a payment provider can come from a file, and a wrong file is explained', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'maydon-'));
  try {
    const good = join(dir, 'good.mjs');
    writeFileSync(good, "export default (config) => ({ name: 'mine-' + config.CURRENCY });");
    assert.equal((await (await loadPayments(loadConfig({ ...env, PAYMENTS: good })))!.kinds[0]!.open()).name, 'mine-EUR');
    const bad = join(dir, 'bad.mjs');
    writeFileSync(bad, 'export const nothing = 1;');
    await assert.rejects(loadPayments(loadConfig({ ...env, PAYMENTS: bad })), /no default export/);
    // Owners can only connect accounts when the module says what to ask them for
    const owners = { PAYMENT_ACCOUNTS: 'owners', ENCRYPTION_KEY: 'x'.repeat(32) };
    await assert.rejects(loadPayments(loadConfig({ ...env, ...owners, PAYMENTS: good })), /no accountFields/);
    assert.throws(() => loadConfig({ ...env, PAYMENTS: good, PAYMENT_ACCOUNTS: 'owners' }), /ENCRYPTION_KEY/);
  } finally {
    rmSync(dir, { recursive: true });
  }
  assert.equal(await loadPayments(loadConfig(env)), null);
  // Payme cannot give money back by itself, so somebody has to be there to do it
  await assert.rejects(loadPayments(loadConfig({ ...env, CURRENCY: 'UZS', PAYMENTS: 'payme' })), /PAYMENT_ACCOUNTS=owners/);
});

test('several payment services side by side, and what each of them needs', async () => {
  const owners = { ...env, CURRENCY: 'UZS', PAYMENT_ACCOUNTS: 'owners', ENCRYPTION_KEY: 'x'.repeat(32) };
  const load = (over: object) => loadPayments(loadConfig({ ...owners, ...over }));
  assert.deepEqual((await load({ PAYMENTS: 'payme, click,payme' }))!.kinds.map((k) => k.title), ['Payme', 'Click']);
  await assert.rejects(loadPayments(loadConfig({ ...env, PAYMENTS: 'test,click' })), /PAYMENT_ACCOUNTS=owners/);
  await assert.rejects(load({ PAYMENTS: 'click', CURRENCY: 'EUR' }), /click takes Uzbek sums/);
  await assert.rejects(load({ PAYMENTS: 'uzum' }), /UZUM_API_URL/);
  assert.throws(() => loadConfig({ ...env, NODE_ENV: 'production', SMS_PROVIDER: 'webhook', SMS_WEBHOOK_URL: 'https://x', PAYMENTS: 'payme,test' }), /test confirms bookings without any money/);
});

test('the service is free unless the settings say otherwise', () => {
  const free = loadConfig(env);
  assert.deepEqual([free.SERVICE_FEE_MONTHLY, free.SERVICE_FEE_PERCENT], [0, 0]);
  assert.throws(() => loadConfig({ ...env, SERVICE_FEE_PERCENT: '5' }), /SERVICE_FEE_DETAILS/);
  assert.equal(loadConfig({ ...env, SERVICE_FEE_PERCENT: '2.5', SERVICE_FEE_DETAILS: 'IBAN' }).SERVICE_FEE_PERCENT, 2.5);
});

test('the link to Payme is the one from its documentation', async () => {
  // https://developer.help.paycom.uz/initsializatsiya-platezhey/otpravka-cheka-po-metodu-get
  const link = (decimals: number, amount: number) =>
    new PaymeProvider('587f72c72cac0d162c722ae2', 'key', decimals).createCheckout({
      paymentId: 197, amount, currency: 'UZS', currencyDecimals: decimals, description: '',
      returnUrl: 'https://site.uz/bookings?paid=5', notifyUrl: '', expiresAt: new Date(),
    });
  for (const [decimals, amount] of [[0, 5], [2, 500]] as const) {
    const url = new URL((await link(decimals, amount)).url);
    assert.equal(url.origin, 'https://checkout.paycom.uz');
    assert.equal(
      Buffer.from(url.pathname.slice(1), 'base64').toString(),
      'm=587f72c72cac0d162c722ae2;ac.payment=197;a=500;c=https://site.uz/bookings?paid=5',
    );
  }
});

test('messages fall back to English', () => {
  assert.match(messagesIn('ru').code('123456'), /^123456: ваш код/);
  assert.equal(messagesIn('fr').code('123456'), messagesIn('en').code('123456'));
  assert.equal(messagesIn(null), messagesIn('en'));
});
