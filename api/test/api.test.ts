import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { forgetKeys } from '../src/modules/accounts.js';
import { completePastBookings } from '../src/modules/bookings.js';
import { monthStart, writeBills } from '../src/modules/fees.js';
import { askAboutPayments, sendRefunds } from '../src/modules/payments.js';
import { sendReminders } from '../src/modules/reminders.js';
import * as click from '../src/providers/click.js';
import * as payme from '../src/providers/payme.js';
import { TestPaymentProvider, accountFields as testFields } from '../src/providers/test.js';
import * as uzum from '../src/providers/uzum.js';
import { paymentService, type PaymentProvider } from '../src/shared/payments.js';
import { WebhookSmsProvider } from '../src/shared/sms.js';
import { addDays, toDbDate, toLocal } from '../src/shared/time.js';

// Needs a PostgreSQL server. Every run creates its own database and drops only that
// one, so nothing that was there before is touched.
const serverUrl = process.env.TEST_DATABASE_URL;
if (!serverUrl) throw new Error('Set TEST_DATABASE_URL, for example postgresql://postgres:postgres@localhost:5432/postgres');
const databaseName = `maydon_test_${randomBytes(6).toString('hex')}`;
const testUrl = new URL(serverUrl);
testUrl.pathname = `/${databaseName}`;
const url = testUrl.toString();

async function onServer(sql: string) {
  const client = new PrismaClient({ datasourceUrl: serverUrl });
  try {
    await client.$executeRawUnsafe(sql);
  } finally {
    await client.$disconnect();
  }
}

const env = {
  NODE_ENV: 'test',
  DATABASE_URL: url,
  JWT_SECRET: 'test-secret-test-secret-test-secret',
  TIMEZONE: 'Asia/Tashkent',
  CURRENCY: 'UZS',
  CURRENCY_DECIMALS: '0',
  COUNTRY: 'UZ',
  LANGUAGES: 'uz,ru,en',
  MAP_CENTER: '39.65,66.97',
  AUTH_RATE_LIMIT_PER_MINUTE: '1000',
};
const config = loadConfig(env);
const texts: { to: string; text: string }[] = [];
let smsDown = false;
const sms = {
  async send(m: { to: string; text: string }) {
    if (smsDown) throw new Error('gateway down');
    texts.push(m);
  },
};

const PASSWORD = 'correct horse battery';
const today = toLocal(new Date(), config.TIMEZONE).date;
const day = (n: number) => addDays(today, n);
let app: FastifyInstance;
let phoneCounter = 0;
const newPhone = () => `+99890${String(++phoneCounter).padStart(7, '0')}`;

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
async function call(method: Method, path: string, body?: object, token?: string, on = app) {
  const res = await on.inject({
    method,
    url: `/api/v1${path}`,
    payload: body,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return { status: res.statusCode, body: (res.body ? res.json() : null) as any };
}
const lastCode = () => /^\d{6}/.exec(texts.at(-1)!.text)![0];

async function newUser(verified = true) {
  const phone = newPhone();
  const res = await call('POST', '/auth/register', { fullName: 'Test Player', phone, password: PASSWORD });
  assert.equal(res.status, 201);
  if (verified) await app.prisma.user.update({ where: { id: res.body.id }, data: { isPhoneVerified: true } });
  return { id: res.body.id as number, phone, token: res.body.accessToken as string };
}
async function newOwner() {
  const res = await call('POST', '/auth/owner/register', { fullName: 'Test Owner', phone: newPhone(), password: PASSWORD });
  assert.equal(res.status, 201);
  return res.body.accessToken as string;
}

let owner: string;
let admin: string;
let sportId: number;
let venueId: number;
let fieldId: number;
const venueBody = { name: 'Test Arena', address: 'Test street 1', city: 'Samarkand', lat: 39.65, lng: 66.97 };
const week = Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, openTime: '08:00', closeTime: '22:00' }));

/** An owner with a venue that players can book */
async function newVenueOf(token: string, name: string) {
  const venue = await call('POST', '/owner/venues', { ...venueBody, name }, token);
  const field = await call('POST', `/owner/venues/${venue.body.venue.id}/fields`, { sportCategoryId: sportId, name: 'Court', pricePerHour: 100_000 }, token);
  await call('PUT', `/owner/fields/${field.body.field.id}/schedule`, { days: week }, token);
  await call('POST', `/owner/venues/${venue.body.venue.id}/submit`, {}, token);
  await approve(venue.body.venue.id);
  return { venueId: venue.body.venue.id as number, fieldId: field.body.field.id as number };
}

async function approve(id: number) {
  const queue = await call('GET', '/admin/moderation', undefined, admin);
  const request = queue.body.requests.find((r: { venueId: number }) => r.venueId === id);
  assert.ok(request, 'venue is waiting for moderation');
  const res = await call('POST', `/admin/moderation/${request.id}/decision`, { decision: 'APPROVED' }, admin);
  assert.equal(res.status, 200);
}
/** A fresh field, so tests do not see each other's bookings. */
async function newField(over: object = {}) {
  const res = await call('POST', `/owner/venues/${venueId}/fields`, { sportCategoryId: sportId, name: 'Pitch', pricePerHour: 100_000, ...over }, owner);
  assert.equal(res.status, 201);
  assert.equal((await call('PUT', `/owner/fields/${res.body.field.id}/schedule`, { days: week }, owner)).status, 200);
  return res.body.field.id as number;
}
const booking = (over: object = {}) => ({ fieldId, date: day(1), startTime: '10:00', durationMinutes: 60, ...over });

before(async () => {
  await onServer(`CREATE DATABASE ${databaseName}`);
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
  app = await buildApp(config, { sms });
  sportId = (await app.prisma.sportCategory.create({ data: { slug: 'football', names: { en: 'Football', ru: 'Футбол' } } })).id;
  const adminPhone = newPhone();
  await app.prisma.admin.create({ data: { phone: adminPhone, passwordHash: await bcrypt.hash(PASSWORD, 4) } });
  admin = (await call('POST', '/auth/admin/login', { phone: adminPhone, password: PASSWORD })).body.accessToken;
  owner = await newOwner();
  venueId = (await call('POST', '/owner/venues', venueBody, owner)).body.venue.id;
  fieldId = await newField();
  assert.equal((await call('POST', `/owner/venues/${venueId}/submit`, {}, owner)).status, 200);
  await approve(venueId);
});
after(async () => {
  await app?.close();
  await onServer(`DROP DATABASE IF EXISTS ${databaseName}`);
});

test('phone confirmation: random code, one use, limited guesses and sends', async () => {
  const user = await newUser(false);
  assert.equal((await call('POST', '/bookings', booking(), user.token)).body.error, 'PHONE_NOT_VERIFIED');
  assert.equal((await call('POST', '/auth/phone/verify', { code: '000000' }, user.token)).body.error, 'CODE_INVALID');

  assert.equal((await call('POST', '/auth/phone/send-code', {}, user.token)).status, 200);
  assert.equal(texts.at(-1)!.to, user.phone);
  const code = lastCode();
  const wrong = code === '123456' ? '654321' : '123456';
  assert.equal((await call('POST', '/auth/phone/send-code', {}, user.token)).body.error, 'CODE_COOLDOWN');

  const row = await app.prisma.phoneVerification.findFirstOrThrow({ where: { userId: user.id } });
  assert.ok(!row.codeHash.includes(code), 'the code itself is not stored');

  // Ten guesses at once must still count as at most five.
  await Promise.all(Array.from({ length: 10 }, () => call('POST', '/auth/phone/verify', { code: wrong }, user.token)));
  assert.equal((await app.prisma.phoneVerification.findUniqueOrThrow({ where: { id: row.id } })).attempts, 5);
  assert.equal((await call('POST', '/auth/phone/verify', { code }, user.token)).status, 400, 'locked after five');

  const age = (id: number) => app.prisma.phoneVerification.update({ where: { id }, data: { createdAt: new Date(Date.now() - 120_000) } });
  await age(row.id);
  assert.equal((await call('POST', '/auth/phone/send-code', {}, user.token)).status, 200);
  assert.equal((await call('POST', '/auth/phone/verify', { code: lastCode() }, user.token)).status, 200);
  assert.equal((await call('POST', '/auth/phone/send-code', {}, user.token)).status, 409);
  assert.equal((await call('POST', '/bookings', booking({ startTime: '20:00' }), user.token)).status, 201);
});

test('phone confirmation: expired codes fail, a failed send can be retried, five sends a day', async () => {
  const user = await newUser(false);
  smsDown = true;
  assert.equal((await call('POST', '/auth/phone/send-code', {}, user.token)).body.error, 'SMS_FAILED');
  smsDown = false;
  for (let i = 0; i < 5; i++) {
    assert.equal((await call('POST', '/auth/phone/send-code', {}, user.token)).status, 200, `send ${i + 1}`);
    await app.prisma.phoneVerification.updateMany({ where: { userId: user.id }, data: { createdAt: new Date(Date.now() - 120_000) } });
  }
  assert.equal((await call('POST', '/auth/phone/send-code', {}, user.token)).body.error, 'CODE_LIMIT');
  await app.prisma.phoneVerification.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1) } });
  assert.equal((await call('POST', '/auth/phone/verify', { code: lastCode() }, user.token)).body.error, 'CODE_INVALID');
});

test('webhook provider posts the message with its token and reports refusals', async () => {
  const seen: { auth?: string; body: string }[] = [];
  let status = 200;
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ auth: req.headers.authorization, body });
      res.writeHead(status).end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    const provider = new WebhookSmsProvider(`http://127.0.0.1:${(server.address() as AddressInfo).port}/sms`, 'secret');
    await provider.send({ to: '+998901112233', text: 'hi' });
    assert.equal(seen[0]!.auth, 'Bearer secret');
    assert.deepEqual(JSON.parse(seen[0]!.body), { to: '+998901112233', text: 'hi' });
    status = 500;
    await assert.rejects(provider.send({ to: '+998901112233', text: 'hi' }), /500/);
  } finally {
    server.close();
  }
});

test('login and tokens: no mix-ups between accounts, roles or token kinds', async () => {
  const user = await newUser();
  assert.equal((await call('POST', '/auth/login', { phone: user.phone, password: 'nope nope' })).status, 401);
  assert.equal((await call('POST', '/auth/owner/login', { phone: user.phone, password: PASSWORD })).status, 401);
  assert.equal((await call('POST', '/auth/register', { fullName: 'Twice', phone: user.phone, password: PASSWORD })).status, 409);
  const { body } = await call('POST', '/auth/login', { phone: user.phone, password: PASSWORD });
  assert.equal((await call('GET', '/bookings/my', undefined, body.refreshToken)).status, 401, 'refresh token is not an access token');
  assert.equal((await call('POST', '/auth/refresh', { refreshToken: body.accessToken })).status, 401, 'and the reverse');
  assert.equal((await call('POST', '/auth/refresh', { refreshToken: body.refreshToken })).status, 200);
  await app.prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
  assert.equal((await call('POST', '/auth/refresh', { refreshToken: body.refreshToken })).status, 401, 'disabled account');
  assert.equal((await call('POST', '/bookings', booking({ startTime: '21:00' }), user.token)).status, 401);

  assert.equal((await call('GET', '/owner/venues')).status, 401);
  assert.equal((await call('GET', '/owner/venues', undefined, user.token)).status, 403);
  assert.equal((await call('GET', '/admin/stats', undefined, owner)).status, 403);
});

test('fifty people race for one slot: exactly one gets it', async () => {
  const id = await newField();
  const rows = Array.from({ length: 50 }, () => ({ fullName: 'Racer', phone: newPhone(), passwordHash: 'x', isPhoneVerified: true }));
  const users = await app.prisma.user.createManyAndReturn({ data: rows, select: { id: true } });
  const results = await Promise.all(
    users.map((u) => call('POST', '/bookings', booking({ fieldId: id }), app.jwt.sign({ sub: u.id, role: 'USER', use: 'access' }))),
  );
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 409 && r.body.error === 'SLOT_TAKEN').length, 49);
  assert.equal(await app.prisma.booking.count({ where: { fieldId: id } }), 1);
});

test('the database itself refuses an overlap, and frees the slot on cancel', async () => {
  const id = await newField();
  const user = await newUser();
  const insert = (startMinute: number, status: 'CONFIRMED' | 'CANCELLED' = 'CONFIRMED') =>
    app.prisma.booking.create({
      data: { fieldId: id, userId: user.id, date: toDbDate(day(2)), startMinute, endMinute: startMinute + 60, bufferMinutes: 15, totalAmount: 0, status },
    });
  const first = await insert(600);
  await assert.rejects(insert(630), /no_overlapping_bookings/);
  await assert.rejects(insert(670), /no_overlapping_bookings/, 'inside the buffer');
  await insert(630, 'CANCELLED');
  await insert(675);
  await app.prisma.booking.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
  await insert(600);
});

test('a person cannot pass the limit on active bookings, even in parallel', async () => {
  const id = await newField();
  const user = await newUser();
  const times = ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00'];
  const results = await Promise.all(times.map((startTime) => call('POST', '/bookings', booking({ fieldId: id, startTime }), user.token)));
  assert.equal(results.filter((r) => r.status === 201).length, 3);
  assert.equal(results.filter((r) => r.body.error === 'BOOKING_LIMIT').length, 3);
});

test('booking rules: hours, horizon, length, closures, bad input, price', async () => {
  const id = await newField({ bookingHorizonDays: 7, maxBookingHours: 2, pricePerHour: 90_000 });
  const user = await newUser();
  const attempt = async (over: object) => (await call('POST', '/bookings', booking({ fieldId: id, ...over }), user.token)).body.error;
  assert.equal(await attempt({ startTime: '07:30' }), 'SLOT_OUTSIDE_SCHEDULE');
  assert.equal(await attempt({ startTime: '21:30' }), 'SLOT_OUTSIDE_SCHEDULE');
  assert.equal(await attempt({ date: day(-1) }), 'BOOKING_TOO_SOON');
  assert.equal(await attempt({ date: day(8) }), 'BOOKING_TOO_FAR');
  assert.equal(await attempt({ durationMinutes: 150 }), 'BOOKING_TOO_LONG');
  assert.equal(await attempt({ durationMinutes: 45 }), 'VALIDATION');
  assert.equal(await attempt({ date: '2030-02-30' }), 'VALIDATION');
  assert.equal(await attempt({ fieldId: 999_999 }), 'NOT_FOUND');

  const closure = { startAt: `${day(2)}T18:00:00+05:00`, endAt: `${day(4)}T12:00:00+05:00`, reason: 'New turf' };
  assert.equal((await call('POST', `/owner/fields/${id}/blackouts`, closure, owner)).status, 201);
  assert.equal(await attempt({ date: day(2), startTime: '17:30' }), 'SLOT_BLACKOUT');
  assert.equal(await attempt({ date: day(3), startTime: '09:00' }), 'SLOT_BLACKOUT', 'a day in the middle');
  const slots = async (n: number) => (await call('GET', `/fields/${id}/slots?date=${day(n)}`)).body.slots.map((s: { startTime: string }) => s.startTime);
  assert.deepEqual(await slots(3), []);
  assert.equal((await slots(2)).at(-1), '17:00');
  assert.equal((await slots(4))[0], '12:00');

  const ok = await call('POST', '/bookings', booking({ fieldId: id, durationMinutes: 90, totalAmount: 1 }), user.token);
  assert.equal(ok.status, 201);
  assert.equal(ok.body.booking.totalAmount, 135_000, 'the price comes from the field, not from the client');
  assert.equal(ok.body.booking.endTime, '11:30');
});

test('every slot the API offers can be booked, and no offered slot is taken', async () => {
  const id = await newField();
  const [a, b] = [await newUser(), await newUser()];
  await call('POST', '/bookings', booking({ fieldId: id, startTime: '12:00' }), a.token);
  const offered = (await call('GET', `/fields/${id}/slots?date=${day(1)}&durationMinutes=90`)).body.slots as { startTime: string }[];
  const times = offered.map((s) => s.startTime);
  assert.ok(times.includes('10:00') && !times.includes('10:30') && !times.includes('13:00') && times.includes('13:30'));
  for (const startTime of ['10:00', '13:30']) {
    const res = await call('POST', '/bookings', booking({ fieldId: id, startTime, durationMinutes: 90 }), b.token);
    assert.equal(res.status, 201, startTime);
  }
});

test('phone bookings by the owner share the same calendar', async () => {
  const id = await newField();
  const user = await newUser();
  const guest = booking({ fieldId: id, startTime: '18:00', guestName: 'Caller', guestPhone: '+998901234500' });
  assert.equal((await call('POST', '/owner/bookings', guest, await newOwner())).status, 404, 'not their field');
  const res = await call('POST', '/owner/bookings', guest, owner);
  assert.equal(res.status, 201);
  assert.equal(res.body.booking.source, 'OWNER');
  assert.equal(res.body.booking.customer.fullName, 'Caller');
  assert.equal((await call('POST', '/bookings', booking({ fieldId: id, startTime: '18:30' }), user.token)).body.error, 'SLOT_TAKEN');
  assert.equal((await call('POST', '/owner/bookings', guest, owner)).body.error, 'SLOT_TAKEN');
  assert.equal((await call('POST', '/owner/bookings', { ...guest, guestName: '' }, owner)).status, 422);
});

test('bookings are private to the player, the venue owner and admins', async () => {
  const id = await newField();
  const [mine, other] = [await newUser(), await newUser()];
  const { body } = await call('POST', '/bookings', booking({ fieldId: id }), mine.token);
  const path = `/bookings/${body.booking.id}`;
  for (const [token, status] of [[mine.token, 200], [owner, 200], [admin, 200], [other.token, 404], [await newOwner(), 404]] as const) {
    assert.equal((await call('GET', path, undefined, token)).status, status);
  }
  assert.equal((await call('POST', `${path}/cancel`, {}, other.token)).status, 404);
  const cancelled = await call('POST', `${path}/cancel`, {}, mine.token);
  assert.equal(cancelled.status, 200);
  assert.equal((await call('POST', `${path}/cancel`, {}, mine.token)).body.error, 'CANCEL_NOT_ALLOWED');
  assert.equal((await call('POST', '/bookings', booking({ fieldId: id }), other.token)).status, 201, 'the slot is free again');
});

test('search: right weekday, distance, sport, and nothing that is not bookable', async () => {
  const find = async () =>
    (await call('GET', `/search?sportId=${sportId}&lat=39.65&lng=66.97&date=${day(1)}`)).body;
  assert.ok((await find()).results.some((r: { venue: { id: number } }) => r.venue.id === venueId));
  assert.equal((await call('GET', `/search?sportId=${sportId}&lat=41.31&lng=69.27&date=${day(1)}`)).body.total, 0, 'Tashkent is too far');

  // Open on one weekday only: it must be found on that day and on no other.
  const lone = await newOwner();
  const v = (await call('POST', '/owner/venues', { ...venueBody, name: 'One Day', lat: 38, lng: 65 }, lone)).body.venue.id;
  const f = (await call('POST', `/owner/venues/${v}/fields`, { sportCategoryId: sportId, name: 'F', pricePerHour: 1000 }, lone)).body.field.id;
  const weekday = (toDbDate(day(3)).getUTCDay() + 6) % 7;
  await call('PUT', `/owner/fields/${f}/schedule`, { days: [{ dayOfWeek: weekday, openTime: '10:00', closeTime: '12:00' }] }, lone);
  await call('POST', `/owner/venues/${v}/submit`, {}, lone);
  await approve(v);
  for (let n = 1; n <= 7; n++) {
    const res = await call('GET', `/search?sportId=${sportId}&lat=38&lng=65&date=${day(n)}`);
    assert.equal(res.body.total, n === 3 ? 1 : 0, `day +${n}`);
  }
});

test('moderation: an edit hides the venue until it is approved again', async () => {
  const lone = await newOwner();
  const v = (await call('POST', '/owner/venues', venueBody, lone)).body.venue.id;
  assert.equal((await call('POST', `/owner/venues/${v}/submit`, {}, lone)).status, 400, 'no field yet');
  const f = (await call('POST', `/owner/venues/${v}/fields`, { sportCategoryId: sportId, name: 'F', pricePerHour: 1000 }, lone)).body.field.id;
  await call('PUT', `/owner/fields/${f}/schedule`, { days: week }, lone);
  assert.equal((await call('GET', `/venues/${v}`)).status, 404, 'a draft is not public');
  await call('POST', `/owner/venues/${v}/submit`, {}, lone);
  await approve(v);
  assert.equal((await call('GET', `/venues/${v}`)).status, 200);

  const same = await call('PATCH', `/owner/venues/${v}`, venueBody, lone);
  assert.equal(same.body.sentBackToModeration, false, 'saving without changes keeps it public');
  const edit = await call('PATCH', `/owner/venues/${v}`, { address: 'Another street 2' }, lone);
  assert.equal(edit.body.sentBackToModeration, true);
  assert.equal((await call('GET', `/venues/${v}`)).status, 404);
  assert.equal((await call('PATCH', `/owner/venues/${v}`, { name: 'Hijack' }, owner)).status, 404, 'not their venue');
  await approve(v);
  assert.equal((await call('POST', `/admin/venues/${v}/visibility`, { isActive: false }, admin)).status, 200);
  assert.equal((await call('GET', `/venues/${v}`)).status, 404);
});

test('past bookings are completed, and a no-show only after the start', async () => {
  const id = await newField();
  const user = await newUser();
  const row = (n: number) =>
    app.prisma.booking.create({ data: { fieldId: id, userId: user.id, date: toDbDate(day(n)), startMinute: 600, endMinute: 660, bufferMinutes: 0, totalAmount: 0 } });
  const [past, future] = [await row(-1), await row(1)];
  await completePastBookings(app.prisma, config.TIMEZONE);
  const status = async (bookingId: number) => (await app.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status;
  assert.equal(await status(past.id), 'COMPLETED');
  assert.equal(await status(future.id), 'CONFIRMED');
  assert.equal((await call('POST', `/owner/bookings/${past.id}/no-show`, {}, owner)).status, 200);
  assert.equal((await call('POST', `/owner/bookings/${future.id}/no-show`, {}, owner)).status, 400);
  assert.equal((await call('POST', `/bookings/${past.id}/cancel`, {}, user.token)).status, 409);
});

test('too many login attempts are slowed down', async () => {
  const strict = await buildApp({ ...config, AUTH_RATE_LIMIT_PER_MINUTE: 3 }, { sms });
  try {
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) {
      codes.push((await strict.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { phone: '+998900000000', password: 'x' } })).statusCode);
    }
    assert.deepEqual(codes, [401, 401, 401, 429]);
  } finally {
    await strict.close();
  }
});

test('the web app learns about the installation, and cities come from the venues', async () => {
  const { body } = await call('GET', '/config');
  assert.deepEqual(body, {
    siteName: 'Maydon',
    timeZone: 'Asia/Tashkent',
    currency: 'UZS',
    currencyDecimals: 0,
    callingCode: '+998',
    languages: ['uz', 'ru', 'en'],
    mapCenter: { lat: 39.65, lng: 66.97 },
    payment: null,
    serviceFee: false,
  });
  const second = await call('POST', '/owner/venues', { ...venueBody, city: ' samarkand ', lat: 39.67, lng: 66.99 }, owner);
  assert.equal(second.status, 201);
  const { places } = (await call('GET', '/places')).body;
  assert.deepEqual(places.map((p: { name: string }) => p.name), ['Samarkand'], 'drafts do not count');
});

test('a local phone number signs in to the same account', async () => {
  const user = await newUser();
  const local = user.phone.replace('+998', '');
  assert.equal((await call('POST', '/auth/login', { phone: local, password: PASSWORD })).body.id, user.id);
  assert.equal((await call('POST', '/auth/register', { fullName: 'Twin', phone: local, password: PASSWORD })).status, 409);
});

test('messages come in the language of the player', async () => {
  const res = await call('POST', '/auth/register', { fullName: 'Test', phone: newPhone(), password: PASSWORD, language: 'ru' });
  await call('POST', '/auth/phone/send-code', {}, res.body.accessToken);
  assert.match(texts.at(-1)!.text, /ваш код/);
  assert.equal((await call('PATCH', '/auth/me', { language: 'fr' }, res.body.accessToken)).status, 422);
  assert.equal((await call('PATCH', '/auth/me', { language: 'en' }, res.body.accessToken)).status, 200);
});

test('evening prices: shown with the slot, charged with the booking, sorted by in search', async () => {
  const id = await newField({ pricePerHour: 100_000 });
  const rules = [{ days: [0, 1, 2, 3, 4, 5, 6], from: '18:00', to: '22:00', pricePerHour: 150_000 }];
  assert.equal((await call('PUT', `/owner/fields/${id}/prices`, { rules }, owner)).status, 200);
  assert.equal((await call('PUT', `/owner/fields/${id}/prices`, { rules }, await newOwner())).status, 404);
  const { slots } = (await call('GET', `/fields/${id}/slots?date=${day(1)}`)).body;
  const priceAt = (t: string) => slots.find((s: { startTime: string }) => s.startTime === t).price;
  assert.deepEqual(['17:00', '17:30', '18:00'].map(priceAt), [100_000, 125_000, 150_000]);
  const user = await newUser();
  const made = await call('POST', '/bookings', booking({ fieldId: id, startTime: '17:30' }), user.token);
  assert.equal(made.body.booking.totalAmount, 125_000);
  const venue = (await call('GET', `/venues/${venueId}`)).body.venue;
  assert.deepEqual(venue.fields.find((f: { id: number }) => f.id === id).priceRules, rules);
});

test('weekly series: names the taken weeks, can skip them, cancels the rest at once', async () => {
  const id = await newField({ bookingHorizonDays: 7 });
  const player = await newUser();
  assert.equal((await call('POST', '/bookings', booking({ fieldId: id, date: day(7) }), player.token)).status, 201);
  await call('POST', `/owner/fields/${id}/blackouts`, { startAt: `${day(14)}T00:00:00+05:00`, endAt: `${day(15)}T00:00:00+05:00` }, owner);

  const series = { fieldId: id, date: day(7 * 4), startTime: '10:00', durationMinutes: 60, guestName: 'Team', weeks: 3 };
  const clean = await call('POST', '/owner/bookings', { ...series, startTime: '12:00' }, owner);
  assert.equal(clean.status, 201, 'an owner may plan past the horizon of players');
  assert.deepEqual(clean.body.created, [day(28), day(35), day(42)]);

  const early = { ...series, date: day(7), weeks: 4 };
  const refused = await call('POST', '/owner/bookings', early, owner);
  assert.equal(refused.body.error, 'SERIES_CONFLICT');
  assert.deepEqual(refused.body.details.dates, [day(7), day(14)]);
  assert.equal(await app.prisma.booking.count({ where: { fieldId: id, guestName: 'Team' } }), 3, 'all or nothing');

  const partly = await call('POST', '/owner/bookings', { ...early, skipTaken: true }, owner);
  assert.deepEqual([partly.body.created, partly.body.skipped], [[day(21), day(28)], [day(7), day(14)]]);

  const rows = await app.prisma.booking.findMany({ where: { seriesId: clean.body.booking.seriesId }, orderBy: { date: 'asc' } });
  const cancel = await call('POST', `/bookings/${rows[1]!.id}/cancel`, { following: true }, owner);
  assert.equal(cancel.body.cancelledCount, 2);
  assert.equal((await app.prisma.booking.findUnique({ where: { id: rows[0]!.id } }))!.status, 'CONFIRMED');
});

test('reminders: once, in time, in the right language, and again after a failure', async () => {
  const soon = loadConfig({ ...env, REMINDER_HOURS: '48' });
  const id = await newField();
  const user = await newUser();
  await app.prisma.user.update({ where: { id: user.id }, data: { language: 'en' } });
  const add = (n: number, createdDaysAgo: number, over: object = {}) =>
    app.prisma.booking.create({
      data: {
        fieldId: id, userId: user.id, date: toDbDate(day(n)), startMinute: 600, endMinute: 660, bufferMinutes: 0, totalAmount: 0,
        createdAt: new Date(Date.now() - createdDaysAgo * 86_400_000), ...over,
      },
    });
  await add(1, 5);
  await add(5, 5); // too far ahead
  await add(1, 0, { startMinute: 720, endMinute: 780 }); // booked a moment ago
  await add(1, 5, { startMinute: 840, endMinute: 900, userId: null, guestName: 'Guest', guestPhone: newPhone() });
  const mine = () => texts.filter((m) => m.to === user.phone);
  const run = () => sendReminders(app.prisma, soon, sms, app.log);

  assert.equal(await sendReminders(app.prisma, config, sms, app.log), 0, 'off unless switched on');
  smsDown = true;
  await run();
  smsDown = false;
  assert.equal(mine().length, 0);
  await Promise.all([run(), run()]);
  await run();
  assert.deepEqual(mine().map((m) => m.text), ['Your game is tomorrow at 10:00: Test Arena, Pitch.']);
});

test('online payment: deposit, hold, confirmation, refunds, and no way to fake it', async (t) => {
  const provider = new TestPaymentProvider('http://web', 'secret');
  const paid = loadConfig({ ...env, PAYMENTS: 'test', DEPOSIT_PERCENT: '30', MAX_ACTIVE_BOOKINGS_PER_USER: '50' });
  const shop = await buildApp(paid, { sms, payments: paymentService(paid, { test: { default: () => provider } }) });
  t.after(() => shop.close());
  const id = await newField({ pricePerHour: 100_001 });
  const user = await newUser();
  const book = (startTime: string, over: object = {}) =>
    call('POST', '/bookings', booking({ fieldId: id, startTime, payOnline: true, ...over }), user.token, shop);
  /** Presses a button on the page of the test provider. */
  const press = async (url: string, button: 'paid' | 'failed') => {
    const message = new URL(url).searchParams.get(button)!;
    return (await call('POST', '/payments/webhook', { message }, undefined, shop)).status;
  };
  const stateOf = async (bookingId: number) =>
    (await call('GET', `/bookings/${bookingId}`, undefined, user.token, shop)).body.booking;
  const reference = (url: string) => JSON.parse(new URL(url).searchParams.get('paid')!.split(/\.(.*)/s)[1]!).reference;

  // Without asking for it, a booking is paid at the venue
  const onSite = await book('08:00', { payOnline: false });
  assert.deepEqual([onSite.body.booking.status, onSite.body.payment], ['CONFIRMED', null]);

  const a = await book('10:00');
  assert.equal(a.body.booking.status, 'AWAITING_PAYMENT');
  assert.equal(a.body.payment.amount, 30_001, '30 percent, rounded up');
  assert.equal((await call('POST', '/bookings', booking({ fieldId: id }), (await newUser()).token)).body.error, 'SLOT_TAKEN');
  const again = await call('POST', `/bookings/${a.body.booking.id}/pay`, {}, user.token, shop);
  assert.equal(again.body.payment.url, a.body.payment.url, 'the same payment, not a second one');

  const forged = new URL(a.body.payment.url).searchParams.get('failed')!.replace('FAILED', 'PAID');
  assert.equal((await call('POST', '/payments/webhook', { message: forged }, undefined, shop)).status, 400);
  assert.equal((await call('POST', '/payments/webhook', { message: 'nonsense' }, undefined, shop)).status, 400);
  assert.equal((await stateOf(a.body.booking.id)).status, 'AWAITING_PAYMENT');

  assert.equal(await press(a.body.payment.url, 'paid'), 204);
  assert.equal(await press(a.body.payment.url, 'paid'), 204, 'a repeated notification changes nothing');
  const confirmed = await stateOf(a.body.booking.id);
  assert.deepEqual([confirmed.status, confirmed.paidAmount, confirmed.expiresAt], ['CONFIRMED', 30_001, null]);

  // Cancelled in time: the money goes back once
  await call('POST', `/bookings/${a.body.booking.id}/cancel`, {}, user.token, shop);
  assert.deepEqual(provider.refunded, [reference(a.body.payment.url)]);
  assert.equal((await stateOf(a.body.booking.id)).refundedAmount, 30_001);

  // Not paid in time: the slot is free again, and a late payment is returned
  const b = await book('12:00');
  await app.prisma.booking.update({ where: { id: b.body.booking.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const free = (await call('GET', `/fields/${id}/slots?date=${day(1)}`)).body.slots.map((s: { startTime: string }) => s.startTime);
  assert.ok(free.includes('12:00'), 'free even before the sweep');
  const c = await book('12:00', { payOnline: false });
  assert.equal(c.status, 201);
  assert.equal(await press(b.body.payment.url, 'paid'), 204);
  assert.equal((await stateOf(b.body.booking.id)).status, 'CANCELLED');
  assert.equal(provider.refunded.at(-1), reference(b.body.payment.url));

  // Declined, then paid with another card
  const d = await book('14:00');
  assert.equal(await press(d.body.payment.url, 'failed'), 204);
  const retry = await call('POST', `/bookings/${d.body.booking.id}/pay`, {}, user.token, shop);
  assert.notEqual(retry.body.payment.url, d.body.payment.url);
  assert.equal(await press(retry.body.payment.url, 'paid'), 204);
  assert.equal((await stateOf(d.body.booking.id)).status, 'CONFIRMED');

  // Cancelled too late: the player loses the deposit. When the venue cancels, nobody loses anything
  await app.prisma.field.update({ where: { id }, data: { cancellationPolicy: 'STRICT' } });
  const near = toLocal(new Date(Date.now() + 5 * 3_600_000), config.TIMEZONE);
  await app.prisma.booking.update({
    where: { id: d.body.booking.id },
    data: { date: toDbDate(near.date), startMinute: near.minutes, endMinute: near.minutes + 1 },
  });
  const before = provider.refunded.length;
  const late = await call('POST', `/bookings/${d.body.booking.id}/cancel`, {}, user.token, shop);
  assert.equal(late.body.isLate, true);
  assert.equal(provider.refunded.length, before);
  const e = await book('16:00');
  await press(e.body.payment.url, 'paid');
  await call('POST', `/bookings/${e.body.booking.id}/cancel`, {}, owner, shop);
  assert.equal(provider.refunded.length, before + 1);

  // A refund that fails is not forgotten
  await app.prisma.field.update({ where: { id }, data: { cancellationPolicy: 'SOFT' } });
  const f = await book('18:00');
  await press(f.body.payment.url, 'paid');
  const refund = provider.refund.bind(provider);
  provider.refund = async () => { throw new Error('provider down'); };
  assert.equal((await call('POST', `/bookings/${f.body.booking.id}/cancel`, {}, user.token, shop)).status, 200);
  provider.refund = refund;
  assert.deepEqual(await Promise.all([1, 2].map(() => sendRefunds(app.prisma, paid, shop.context.payments, app.log))).then((n) => n.sort()), [0, 1]);

  // The provider does not answer: no booking is left behind
  provider.createCheckout = async () => { throw new Error('provider down'); };
  assert.equal((await book('20:00')).body.error, 'PAYMENT_UNAVAILABLE');
  assert.equal((await book('20:00', { payOnline: false })).status, 201);
  // Where payment is off, nobody can ask for it
  assert.equal((await call('POST', '/bookings', booking({ fieldId: id, startTime: '21:00', payOnline: true }), user.token)).status, 400);
});

test('every owner is paid on an account of their own, and nobody else can touch it', async (t) => {
  const opened: { key?: string; refunded: string[] }[] = [];
  let refused = false;
  const own = loadConfig({ ...env, PAYMENTS: 'test', PAYMENT_ACCOUNTS: 'owners', ENCRYPTION_KEY: 'k'.repeat(32), PAYMENT_REQUIRED: 'true', MAX_ACTIVE_BOOKINGS_PER_USER: '50' });
  const service = paymentService(own, { test: {
    accountFields: testFields,
    default: (_config, _env, account) => {
      const provider: PaymentProvider = new TestPaymentProvider('http://web', account!.key!);
      const seen = { key: account!.key, refunded: [] as string[] };
      opened.push(seen);
      return Object.assign(provider, {
        refund: async ({ reference }: { reference: string }) => { seen.refunded.push(reference); },
        check: async () => { if (refused) throw new Error(`no such key ${account!.key}`); },
      });
    },
  } });
  const lines: string[] = [];
  const shop = await buildApp({ ...own, NODE_ENV: 'development' }, { sms, payments: service, log: { write: (line) => void lines.push(line) } });
  t.after(() => shop.close());
  const on = (method: Method, path: string, body?: object, token?: string) => call(method, path, body, token, shop);

  const [ann, bob] = [await newOwner(), await newOwner()];
  const [annVenue, bobVenue] = [await newVenueOf(ann, 'Ann Arena'), await newVenueOf(bob, 'Bob Arena')];
  const player = await newUser();
  const book = (fieldId: number, startTime: string) => on('POST', '/bookings', booking({ fieldId, startTime }), player.token);
  const press = (url: string, notify = new URL(url).searchParams.get('notify')!) =>
    on('POST', notify, { message: new URL(url).searchParams.get('paid')! });
  const status = async (id: number) => (await app.prisma.booking.findUnique({ where: { id } }))!.status;
  const connect = (token: string, shopNumber: string, key: string, password = PASSWORD) =>
    on('PUT', '/owner/payment-account', { values: { shop: shopNumber, key }, password }, token);

  // Without an account people pay at the venue, even where paying online is a must
  assert.equal((await on('GET', `/venues/${annVenue.venueId}`)).body.venue.paysOnline, false);
  assert.equal((await book(annVenue.fieldId, '08:00')).body.booking.status, 'CONFIRMED');
  assert.equal((await on('POST', '/bookings', booking({ fieldId: annVenue.fieldId, startTime: '20:00', payOnline: true }), player.token)).status, 400);

  // Only the owner, and only with the password
  assert.equal((await connect(ann, 'ann-shop', 'ann-key-1', 'wrong password')).body.error, 'PASSWORD_WRONG');
  assert.equal((await connect(player.token, 'x', 'y')).status, 403);
  assert.equal((await on('PUT', '/owner/payment-account', { values: { shop: 'ann-shop' }, password: PASSWORD }, ann)).status, 422);
  refused = true;
  assert.equal((await connect(ann, 'ann-shop', 'ann-key-1')).body.error, 'PAYMENT_ACCOUNT_REFUSED');
  refused = false;
  assert.equal(await app.prisma.paymentAccount.count(), 0);

  const first = await connect(ann, 'ann-shop', 'ann-key-1');
  assert.deepEqual(first.body.account.details, { shop: 'ann-shop' });
  await connect(bob, 'bob-shop', 'bob-key-1');
  const venue = (await on('GET', `/venues/${annVenue.venueId}`)).body.venue;
  assert.deepEqual([venue.paysOnline, venue.ownerId], [true, undefined]);
  assert.equal((await on('GET', '/owner/payment-account', undefined, bob)).body.account.details.shop, 'bob-shop');

  // Each booking goes to the account of its venue, and only that account can confirm it
  const a = await book(annVenue.fieldId, '10:00');
  const b = await book(bobVenue.fieldId, '10:00');
  const [annUrl, bobUrl] = [a.body.payment.url, b.body.payment.url] as [string, string];
  const addressOf = (url: string) => new URL(url).searchParams.get('notify')!;
  assert.notEqual(addressOf(annUrl), addressOf(bobUrl));
  assert.equal((await press(annUrl, addressOf(bobUrl))).status, 400, "signed with Ann's key, sent to Bob's address");
  // Bob knows his own key, so he can sign anything, also news about Ann's payment
  const annsReference = JSON.parse(new URL(annUrl).searchParams.get('paid')!.split(/\.(.*)/s)[1]!).reference as string;
  const forger = new TestPaymentProvider('http://web', 'bob-key-1') as unknown as { sign(body: string): string };
  const claim = JSON.stringify({ reference: annsReference, status: 'PAID' });
  const message = `${forger.sign(claim)}.${claim}`;
  assert.equal((await on('POST', addressOf(bobUrl), { message })).status, 404, 'no such payment on his account');
  assert.equal((await on('POST', addressOf(annUrl), { message })).status, 400, 'and his key does not open hers');
  assert.equal((await on('POST', '/payments/webhook', { message })).status, 404, 'there is no address for everybody');
  assert.deepEqual([await status(a.body.booking.id), await status(b.body.booking.id)], ['AWAITING_PAYMENT', 'AWAITING_PAYMENT']);
  assert.equal((await press(annUrl)).status, 204);
  assert.deepEqual([await status(a.body.booking.id), await status(b.body.booking.id)], ['CONFIRMED', 'AWAITING_PAYMENT']);

  // A new key for the same shop: same address, and old payments go back with the new key
  const rotated = await connect(ann, 'ann-shop', 'ann-key-2');
  assert.equal(rotated.body.account.notifyUrl, first.body.account.notifyUrl);
  await on('POST', `/bookings/${a.body.booking.id}/cancel`, {}, player.token);
  assert.deepEqual(opened.filter((o) => o.refunded.length > 0), [{ key: 'ann-key-2', refunded: [annsReference] }]);

  // Another shop: old payments stay with the old one until they are settled
  const c = await book(annVenue.fieldId, '12:00');
  const replaced = await connect(ann, 'ann-other-shop', 'ann-key-3');
  assert.notEqual(replaced.body.account.notifyUrl, first.body.account.notifyUrl);
  assert.equal(await forgetKeys(app.prisma), 0, 'a payment may still come');
  assert.equal((await press(c.body.payment.url)).status, 204);
  assert.equal(await status(c.body.booking.id), 'CONFIRMED');
  opened.length = 0;
  await on('POST', `/bookings/${c.body.booking.id}/cancel`, {}, ann);
  assert.equal(opened.find((o) => o.refunded.length > 0)!.key, 'ann-key-2');

  // Disconnected: nothing new goes there, and the keys are erased when nothing needs them
  assert.equal((await on('POST', '/owner/payment-account/disconnect', { password: 'nope' }, bob)).status, 403);
  assert.equal((await on('POST', '/owner/payment-account/disconnect', { password: PASSWORD }, bob)).status, 200);
  assert.equal((await book(bobVenue.fieldId, '14:00')).body.payment, null);
  assert.equal((await press(bobUrl)).status, 204, 'the page that was open still works');
  await app.prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
  assert.equal(await forgetKeys(app.prisma), 1, "Ann's old shop");
  await app.prisma.booking.update({ where: { id: b.body.booking.id }, data: { status: 'COMPLETED' } });
  assert.equal(await forgetKeys(app.prisma), 1, "Bob's, after the last game");
  assert.equal((await press(bobUrl)).status, 404);

  // Two requests at once leave one account
  await Promise.all([1, 2, 3].map((n) => connect(bob, `bob-${n}`, `bob-key-${n}`)));
  assert.equal(await app.prisma.paymentAccount.count({ where: { retiredAt: null, owner: { venues: { some: { id: bobVenue.venueId } } } } }), 1);

  // The keys are nowhere to be seen: not in answers, not in the log, not in the database
  const everywhere = JSON.stringify([
    first.body, rotated.body, replaced.body, a.body, lines,
    await Promise.all([ann, bob, admin, player.token].map((who) => Promise.all(['/owner/payment-account', '/owner/venues', '/admin/stats', '/bookings/my'].map((p) => on('GET', p, undefined, who))))),
    await app.prisma.paymentAccount.findMany(),
    await app.prisma.auditLog.findMany({ where: { entityType: 'payment_account' } }),
  ]);
  assert.ok(lines.length > 10);
  assert.ok(everywhere.includes('ann-other-shop') && !/(ann|bob)-key/.test(everywhere));
});

test('Payme: both scenarios of its sandbox, and a refund by hand', async (t) => {
  // https://developer.help.paycom.uz/pesochnitsa/
  const own = loadConfig({ ...env, PAYMENTS: 'payme', PAYMENT_ACCOUNTS: 'owners', ENCRYPTION_KEY: 'k'.repeat(32), DEPOSIT_PERCENT: '30', MAX_ACTIVE_BOOKINGS_PER_USER: '50' });
  const shop = await buildApp(own, { sms, payments: paymentService(own, { payme }, {}) });
  t.after(() => shop.close());
  const [ann, bob] = [await newOwner(), await newOwner()];
  const addresses: string[] = [];
  for (const [who, name] of [[ann, 'ann'], [bob, 'bob']] as const) {
    const made = await call('PUT', '/owner/payment-account', { values: { merchantId: `${name}-box`, key: `${name}-key` }, password: PASSWORD }, who, shop);
    addresses.push(new URL(made.body.account.notifyUrl).pathname);
  }
  const { fieldId } = await newVenueOf(ann, 'Payme Arena');
  const player = await newUser();
  const book = async (startTime: string) => {
    const made = await call('POST', '/bookings', booking({ fieldId, startTime, payOnline: true }), player.token, shop);
    const params = Buffer.from(new URL(made.body.payment.url).pathname.slice(1), 'base64').toString();
    return { id: made.body.booking.id as number, payment: /ac\.payment=(\d+)/.exec(params)![1]!, amount: Number(/;a=(\d+)/.exec(params)![1]), params };
  };
  const state = async (id: number) => (await call('GET', `/bookings/${id}`, undefined, player.token, shop)).body.booking;
  /** What Payme sends. Every answer has to be HTTP 200. */
  const rpc = async (method: string, params: object, { key = 'ann-key', to = addresses[0]!, body = '' } = {}) => {
    const res = await shop.inject({
      method: 'POST', url: to, payload: body || JSON.stringify({ id: 7, method, params }),
      headers: { 'content-type': 'text/json; charset=UTF-8', authorization: `Basic ${Buffer.from(`Paycom:${key}`).toString('base64')}` },
    });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers['content-type']), /^text\/json/);
    return res.json() as { id: number | null; result?: any; error?: { code: number; message: { ru: string }; data?: string } };
  };
  const code = async (...args: Parameters<typeof rpc>) => (await rpc(...args)).error?.code;

  const one = await book('08:00');
  assert.ok(one.params.startsWith('m=ann-box;'));
  assert.equal(one.amount, 3_000_000, '30 percent of 100 000 sums, in tiyin');
  const order = { amount: one.amount, account: { payment: one.payment } };
  const now = Date.now();

  // Scenario 1: refuse what is wrong, create, cancel before the payment
  assert.equal(await code('CheckPerformTransaction', order, { key: 'bob-key' }), -32504);
  assert.equal(await code('CheckPerformTransaction', order, { body: '{' }), -32700);
  assert.equal(await code('CheckPerformTransaction', {}), -32600);
  assert.equal(await code('Nonsense', {}), -32601);
  for (const method of ['CheckPerformTransaction', 'CreateTransaction']) {
    assert.equal(await code(method, { ...order, amount: 1, id: 'bad', time: now }), -31001);
    const unknown = await rpc(method, { ...order, account: { payment: '999999' }, id: 'bad', time: now });
    assert.deepEqual([unknown.error!.code, unknown.error!.data], [-31050, 'payment']);
    assert.ok(unknown.error!.message.ru);
  }
  assert.deepEqual(await rpc('CheckPerformTransaction', order), { id: 7, result: { allow: true } });
  const created = await rpc('CreateTransaction', { ...order, id: 't1', time: now });
  assert.deepEqual([created.result.state, created.result.transaction], [1, one.payment]);
  assert.deepEqual(await rpc('CreateTransaction', { ...order, id: 't1', time: now }), created, 'asked again, same answer');
  assert.equal(await code('CreateTransaction', { ...order, id: 't2', time: now }), -31008, 'one at a time');
  const cancelled = await rpc('CancelTransaction', { id: 't1', reason: 3 });
  assert.equal(cancelled.result.state, -1);
  assert.deepEqual((await rpc('CheckTransaction', { id: 't1' })).result, {
    create_time: created.result.create_time, perform_time: 0, cancel_time: cancelled.result.cancel_time,
    transaction: one.payment, state: -1, reason: 3,
  });
  assert.equal(await code('PerformTransaction', { id: 't1' }), -31008);
  assert.equal((await state(one.id)).status, 'AWAITING_PAYMENT', 'the player may try again');

  // Scenario 2: the same link, another card
  await rpc('CreateTransaction', { ...order, id: 't3', time: now });
  const both = await Promise.all([1, 2].map(() => rpc('PerformTransaction', { id: 't3' })));
  assert.equal(both[0]!.result.state, 2);
  assert.deepEqual(both[0], both[1], 'twice at once, paid once');
  assert.deepEqual([(await state(one.id)).status, (await state(one.id)).paidAmount], ['CONFIRMED', 30_000]);
  assert.equal(await code('CheckPerformTransaction', order), -31051);
  assert.equal(await code('PerformTransaction', { id: 'never seen' }), -31003);

  // Bob's cashbox does not know Ann's payments, whatever it says about them
  const asBob = { key: 'bob-key', to: addresses[1]! };
  const two = await book('10:00');
  const second = { amount: two.amount, account: { payment: two.payment } };
  await rpc('CreateTransaction', { ...second, id: 't4', time: now + 1 });
  assert.equal(await code('CheckPerformTransaction', second, asBob), -31050);
  assert.equal(await code('CreateTransaction', { ...second, id: 't5', time: now }, asBob), -31050);
  for (const method of ['PerformTransaction', 'CancelTransaction', 'CheckTransaction']) {
    assert.equal(await code(method, { id: 't4' }, asBob), -31003);
  }
  const period = { from: now, to: now + 10 };
  assert.deepEqual((await rpc('GetStatement', period, asBob)).result.transactions, []);
  const statement = (await rpc('GetStatement', period)).result.transactions as { id: string; state: number; amount: number }[];
  assert.deepEqual(statement.map((x) => [x.id, x.state, x.amount]), [['t1', -1, 3_000_000], ['t3', 2, 3_000_000], ['t4', 1, 3_000_000]]);
  assert.equal((await state(two.id)).status, 'AWAITING_PAYMENT');

  // The player went back and asks for the page again: a fresh number, because the old one is busy
  const again = await call('POST', `/bookings/${two.id}/pay`, {}, player.token, shop);
  assert.ok(!Buffer.from(new URL(again.body.payment.url).pathname.slice(1), 'base64').toString().includes(`ac.payment=${two.payment};`));
  // Too late: refused before any money is taken
  await app.prisma.booking.update({ where: { id: two.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal(await code('PerformTransaction', { id: 't4' }), -31008);
  assert.equal(await app.prisma.payment.count({ where: { bookingId: two.id, status: 'PAID' } }), 0);

  // Cancelled in time: Ann has to give the money back in her cabinet
  await call('POST', `/bookings/${one.id}/cancel`, {}, player.token, shop);
  assert.deepEqual([(await state(one.id)).refundedAmount, (await state(one.id)).refundPending], [30_000, true]);
  assert.equal(await sendRefunds(app.prisma, own, shop.context.payments, app.log), 0);
  const due = (await call('GET', '/owner/refunds', undefined, ann, shop)).body.refunds;
  assert.deepEqual([due.length, due[0].amount, due[0].customer.phone], [1, 30_000, player.phone]);
  assert.deepEqual((await call('GET', '/owner/refunds', undefined, bob, shop)).body.refunds, []);
  assert.equal((await call('POST', `/owner/refunds/${due[0].id}/done`, {}, bob, shop)).status, 404);
  // She does, and Payme tells us
  assert.equal((await rpc('CancelTransaction', { id: 't3', reason: 5 })).result.state, -2);
  assert.deepEqual(await rpc('CancelTransaction', { id: 't3', reason: 5 }), await rpc('CancelTransaction', { id: 't3', reason: 5 }));
  assert.equal((await state(one.id)).refundPending, false);
  assert.deepEqual((await call('GET', '/owner/refunds', undefined, ann, shop)).body.refunds, []);

  // Or she gives the money back some other way and says so
  const three = await book('12:00');
  await rpc('CreateTransaction', { amount: three.amount, account: { payment: three.payment }, id: 't6', time: now });
  await rpc('PerformTransaction', { id: 't6' });
  await call('POST', `/bookings/${three.id}/cancel`, {}, ann, shop);
  const last = (await call('GET', '/owner/refunds', undefined, ann, shop)).body.refunds[0];
  assert.equal((await call('POST', `/owner/refunds/${last.id}/done`, {}, ann, shop)).status, 200);
  assert.equal((await state(three.id)).refundPending, false);

  // Payme gives up after twelve hours, and so do we
  const four = await book('14:00');
  await rpc('CreateTransaction', { amount: four.amount, account: { payment: four.payment }, id: 't7', time: Date.now() - 43_190_000 });
  const row = await app.prisma.payment.findUniqueOrThrow({ where: { id: Number(four.payment) } });
  const [tx] = (row.data as { transactions: { time: number }[] }).transactions;
  await app.prisma.payment.update({ where: { id: row.id }, data: { data: { transactions: [{ ...tx, time: tx!.time - 20_000 }] } } });
  assert.equal(await code('PerformTransaction', { id: 't7' }), -31008);
  assert.deepEqual([(await rpc('CheckTransaction', { id: 't7' })).result.state, (await rpc('CheckTransaction', { id: 't7' })).result.reason], [-1, 4]);
});

/** A payment service on this computer. `answer` gets every request and says what comes back. */
async function fakeService(t: { after: (fn: () => void) => void }, answer: (path: string, body: any, headers: Record<string, unknown>, method: string) => object) {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (part) => (raw += part));
    req.on('end', () => res.end(JSON.stringify(answer(req.url!, raw && JSON.parse(raw), req.headers, req.method!))));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => void server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test('Click: asks, takes the money, tells, and gives it back while it can', async (t) => {
  const asked: string[] = [];
  let reversal = { error_code: 0, error_note: '' };
  const api = await fakeService(t, (path, _body, headers, method) => {
    const [user, digest, time] = String(headers.auth).split(':');
    assert.deepEqual([user, digest], ['33', createHash('sha1').update(`${time}ann-key`).digest('hex')]);
    asked.push(`${method} ${path}`);
    return method === 'DELETE' ? reversal : { error_code: 0, error_note: '', payment_status: 2 };
  });
  const own = loadConfig({ ...env, PAYMENTS: 'payme,click', PAYMENT_ACCOUNTS: 'owners', ENCRYPTION_KEY: 'k'.repeat(32), DEPOSIT_PERCENT: '30', MAX_ACTIVE_BOOKINGS_PER_USER: '50' });
  const shop = await buildApp(own, { sms, payments: paymentService(own, { payme, click }, { CLICK_API_URL: api }) });
  t.after(() => shop.close());

  // The owner chooses the service. Each asks for things of its own
  const ann = await newOwner();
  const connect = (service: string, values: object) => call('PUT', '/owner/payment-account', { service, values, password: PASSWORD }, ann, shop);
  const offer = (await call('GET', '/owner/payment-account', undefined, ann, shop)).body;
  assert.deepEqual(offer.services.map((s: { title: string }) => s.title), ['Payme', 'Click']);
  const values = { serviceId: '11', merchantId: '22', merchantUserId: '33', secretKey: 'ann-key' };
  assert.equal((await connect('click', { merchantId: 'x', key: 'y' })).status, 422);
  assert.equal((await connect('paypal', values)).status, 422);
  const made = await connect('click', values);
  assert.deepEqual(made.body.account.details, { serviceId: '11', merchantId: '22', merchantUserId: '33' });
  assert.equal(made.body.account.service, 'click');
  const address = new URL(made.body.account.notifyUrl).pathname;

  const { fieldId } = await newVenueOf(ann, 'Click Arena');
  const player = await newUser();
  const book = async (startTime: string) => {
    const res = await call('POST', '/bookings', booking({ fieldId, startTime, payOnline: true }), player.token, shop);
    const page = new URL(res.body.payment.url);
    return { id: res.body.booking.id as number, page, payment: page.searchParams.get('transaction_param')! };
  };
  const state = async (id: number) => (await call('GET', `/bookings/${id}`, undefined, player.token, shop)).body.booking;
  let trans = 5000;
  /** What Click sends, signed the way its documentation says */
  const send = async (fields: Record<string, string>, { key = 'ann-key', json = false } = {}) => {
    const f: Record<string, string> = { service_id: '11', click_paydoc_id: '900', amount: '30000.00', error: '0', error_note: 'Success', sign_time: '2027-01-05 10:00:00', ...fields };
    const line = [f.click_trans_id, f.service_id, key, f.merchant_trans_id, f.action === '1' ? f.merchant_prepare_id : '', f.amount, f.action, f.sign_time].join('');
    f.sign_string ??= createHash('md5').update(line).digest('hex');
    const res = await shop.inject({
      method: 'POST', url: address, payload: json ? JSON.stringify(f) : new URLSearchParams(f).toString(),
      headers: { 'content-type': json ? 'application/json' : 'application/x-www-form-urlencoded' },
    });
    assert.equal(res.statusCode, 200);
    return res.json() as { error: number; merchant_prepare_id?: number; merchant_confirm_id?: number; click_trans_id: number };
  };
  const prepare = (payment: string, click_trans_id: string, over: Record<string, string> = {}, how = {}) =>
    send({ action: '0', merchant_trans_id: payment, click_trans_id, ...over }, how);
  const complete = (payment: string, click_trans_id: string, over: Record<string, string> = {}, how = {}) =>
    send({ action: '1', merchant_trans_id: payment, merchant_prepare_id: payment, click_trans_id, ...over }, how);

  const one = await book('08:00');
  assert.equal(one.page.origin + one.page.pathname, 'https://my.click.uz/services/pay');
  assert.deepEqual(['service_id', 'merchant_id', 'amount'].map((k) => one.page.searchParams.get(k)), ['11', '22', '30000.00']);
  const id = String(++trans);
  // Refuse what is wrong
  assert.equal((await prepare(one.payment, id, {}, { key: 'another key' })).error, -1);
  assert.equal((await prepare(one.payment, id, { sign_string: 'short' })).error, -1);
  assert.equal((await prepare(one.payment, id, { amount: '1000.00' })).error, -2);
  assert.equal((await prepare(one.payment, id, { action: '7' })).error, -3);
  assert.equal((await prepare('999999', id)).error, -5);
  assert.equal((await complete(one.payment, id)).error, -6, 'nobody asked first');
  assert.equal((await send({ action: '0' })).error, -8);
  // Ask, ask again, and somebody else at the same time
  assert.deepEqual([(await prepare(one.payment, id)).merchant_prepare_id, (await prepare(one.payment, id, {}, { json: true })).error], [Number(one.payment), 0]);
  assert.equal((await prepare(one.payment, String(++trans))).error, -9, 'one at a time');
  assert.equal((await complete(one.payment, id, { amount: '1.00' })).error, -2);
  assert.equal((await state(one.id)).status, 'AWAITING_PAYMENT');
  const both = await Promise.all([1, 2].map(() => complete(one.payment, id)));
  assert.deepEqual(both.map((b) => b.error).sort(), [-4, 0], 'twice at once, paid once');
  assert.deepEqual([(await state(one.id)).status, (await state(one.id)).paidAmount], ['CONFIRMED', 30_000]);
  assert.equal((await prepare(one.payment, String(++trans))).error, -4);

  // No money on the card, then another try
  const two = await book('10:00');
  const failed = String(++trans);
  await prepare(two.payment, failed);
  assert.equal((await complete(two.payment, failed, { error: '-5017' })).error, -9);
  assert.equal((await complete(two.payment, failed)).error, -9, 'a cancelled one stays cancelled');
  assert.equal((await state(two.id)).status, 'AWAITING_PAYMENT');
  const second = String(++trans);
  assert.equal((await prepare(two.payment, second)).error, 0);
  // The money came after the time was given away: taken, and given back
  await app.prisma.booking.update({ where: { id: two.id }, data: { expiresAt: new Date(Date.now() - 1000), status: 'CANCELLED', cancelledBy: 'SYSTEM' } });
  assert.equal((await complete(two.payment, second, { click_paydoc_id: '901' })).error, 0);
  assert.deepEqual(asked, ['GET /payment/status/11/901', 'DELETE /payment/reversal/11/901']);
  assert.equal((await app.prisma.payment.findUniqueOrThrow({ where: { id: Number(two.payment) } })).status, 'REFUNDED');

  // A new month has begun, and Click refuses: the owner gets it on the list
  reversal = { error_code: -514, error_note: 'not this month' };
  assert.deepEqual((await call('GET', '/owner/refunds', undefined, ann, shop)).body.refunds, []);
  await call('POST', `/bookings/${one.id}/cancel`, {}, player.token, shop);
  const due = (await call('GET', '/owner/refunds', undefined, ann, shop)).body.refunds;
  assert.deepEqual([due.length, due[0].amount], [1, 30_000]);
  asked.length = 0;
  assert.equal(await sendRefunds(app.prisma, own, shop.context.payments, app.log), 0);
  assert.deepEqual(asked, [], 'Click is not asked again');
  assert.equal((await call('POST', `/owner/refunds/${due[0].id}/done`, {}, ann, shop)).status, 200);
  assert.equal((await state(one.id)).refundPending, false);

  // Another service: what was paid through Click still goes back through Click
  const three = await book('12:00');
  const last = String(++trans);
  await prepare(three.payment, last);
  await complete(three.payment, last, { click_paydoc_id: '902' });
  assert.equal((await connect('payme', { merchantId: 'ann-box', key: 'ann-payme-key' })).body.account.service, 'payme');
  const four = await call('POST', '/bookings', booking({ fieldId, startTime: '14:00', payOnline: true }), player.token, shop);
  assert.equal(new URL(four.body.payment.url).origin, 'https://checkout.paycom.uz');
  reversal = { error_code: 0, error_note: '' };
  asked.length = 0;
  await call('POST', `/bookings/${three.id}/cancel`, {}, player.token, shop);
  assert.deepEqual(asked, ['GET /payment/status/11/902', 'DELETE /payment/reversal/11/902']);

  // Payme is not offered any more: nothing breaks, people pay at the venue
  const less = await buildApp(own, { sms, payments: paymentService(own, { click }, {}) });
  t.after(() => less.close());
  assert.equal((await call('POST', '/bookings', booking({ fieldId, startTime: '16:00' }), player.token, less)).body.payment, null);
});

test('Uzum: believes only what Uzum itself answers, and finds news that got lost', async (t) => {
  interface Order { orderId: string; status: string; merchantOrderId: string; amount: number; refundedAmount: number }
  const orders = new Map<string, Order>();
  const refunds: string[] = [];
  let refundCode = 0;
  const api = await fakeService(t, (path, body, headers) => {
    if (headers['x-terminal-id'] !== 'term-1' || headers['x-api-key'] !== 'uzum-key') return { errorCode: 3001, message: 'Terminal not found' };
    const order = orders.get(body.orderId);
    if (path === '/api/v1/payment/register') {
      assert.equal(body.currency, 860);
      assert.ok(body.sessionTimeoutSecs >= 600 && body.sessionTimeoutSecs <= 1800);
      const orderId = randomUUID();
      orders.set(orderId, { orderId, status: 'REGISTERED', merchantOrderId: body.orderNumber, amount: body.amount, refundedAmount: 0 });
      return { errorCode: 0, message: 'ok', result: { orderId, paymentRedirectUrl: `https://pay.example/${orderId}` } };
    }
    if (!order) return { errorCode: 3005, message: 'Payment not found' };
    if (path === '/api/v1/payment/getOrderStatus') return { errorCode: 0, message: 'ok', result: order };
    assert.equal(path, '/api/v1/acquiring/refund');
    if (refundCode) return { errorCode: refundCode, message: 'no' };
    refunds.push(`${headers['x-operation-id']} ${body.amount}`);
    Object.assign(order, { status: 'REFUNDED', refundedAmount: body.amount });
    return { errorCode: 0, message: 'ok', result: {} };
  });
  const own = loadConfig({ ...env, PAYMENTS: 'uzum', PAYMENT_ACCOUNTS: 'owners', ENCRYPTION_KEY: 'k'.repeat(32), DEPOSIT_PERCENT: '30', MAX_ACTIVE_BOOKINGS_PER_USER: '50' });
  const shop = await buildApp(own, { sms, payments: paymentService(own, { uzum }, { UZUM_API_URL: `${api}/` }) });
  t.after(() => shop.close());
  const ann = await newOwner();
  const connect = (apiKey: string) => call('PUT', '/owner/payment-account', { values: { terminalId: 'term-1', apiKey }, password: PASSWORD }, ann, shop);
  assert.equal((await connect('a wrong key')).body.error, 'PAYMENT_ACCOUNT_REFUSED');
  const address = new URL((await connect('uzum-key')).body.account.notifyUrl).pathname;
  const { fieldId } = await newVenueOf(ann, 'Uzum Arena');
  const player = await newUser();
  const book = async (startTime: string) => {
    const res = await call('POST', '/bookings', booking({ fieldId, startTime, payOnline: true }), player.token, shop);
    return { id: res.body.booking.id as number, order: orders.get(new URL(res.body.payment.url).pathname.slice(1))! };
  };
  const state = async (id: number) => (await call('GET', `/bookings/${id}`, undefined, player.token, shop)).body.booking;
  const tell = async (orderId: string, operationState = 'SUCCESS') =>
    (await shop.inject({ method: 'POST', url: address, payload: { orderId, operationState, operationType: 'COMPLETE', orderNumber: '1' } })).statusCode;

  const one = await book('08:00');
  assert.equal(one.order.amount, 3_000_000, 'in tiyin');
  // Anybody can write "paid" to us. Uzum says it is not
  assert.equal(await tell(one.order.orderId), 200);
  assert.equal((await state(one.id)).status, 'AWAITING_PAYMENT');
  one.order.status = 'COMPLETED';
  one.order.amount = 100;
  assert.equal(await tell(one.order.orderId), 400, 'another amount');
  one.order.amount = 3_000_000;
  assert.deepEqual([await tell(one.order.orderId), await tell(one.order.orderId)], [200, 200]);
  assert.equal((await state(one.id)).status, 'CONFIRMED');
  assert.equal(await tell(randomUUID()), 400);

  // The notification never came
  const two = await book('10:00');
  two.order.status = 'COMPLETED';
  const ask = () => askAboutPayments(app.prisma, own, shop.context.payments, app.log);
  assert.equal(await ask(), 0, 'not yet');
  const waited = () => app.prisma.$executeRaw`UPDATE payments SET updated_at = now() - interval '6 minutes' WHERE status = 'PENDING' AND provider = 'uzum'`;
  await waited();
  assert.equal(await ask(), 1);
  assert.equal((await state(two.id)).status, 'CONFIRMED');
  const three = await book('12:00');
  three.order.status = 'DECLINED';
  await waited();
  assert.equal(await ask(), 1);
  assert.equal((await state(three.id)).status, 'AWAITING_PAYMENT', 'the player may try again');

  // Back once, with a number that stays the same
  await call('POST', `/bookings/${one.id}/cancel`, {}, player.token, shop);
  assert.match(refunds[0]!, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12} 3000000$/);
  assert.equal((await state(one.id)).refundPending, false);
  await app.prisma.payment.updateMany({ where: { reference: one.order.orderId }, data: { status: 'REFUND_PENDING' } });
  await sendRefunds(app.prisma, own, shop.context.payments, app.log);
  assert.equal(refunds.length, 1, 'Uzum says it is done already');
  // An error is tried again, "too late" is left to the owner
  refundCode = 5000;
  await call('POST', `/bookings/${two.id}/cancel`, {}, player.token, shop);
  const list = async () => (await call('GET', '/owner/refunds', undefined, ann, shop)).body.refunds.length;
  assert.equal(await list(), 0);
  refundCode = 3022;
  await sendRefunds(app.prisma, own, shop.context.payments, app.log);
  assert.equal(await list(), 1);
});

test('the service fee: nobody pays until you say so, and then exactly what was agreed', async (t) => {
  const [ann, bob] = [await newOwner(), await newOwner()];
  const { venueId: annVenue, fieldId } = await newVenueOf(ann, 'Fee Arena');
  await newVenueOf(bob, 'Free Arena');
  const idOf = async (venue: number) => (await app.prisma.venue.findUniqueOrThrow({ where: { id: venue } })).ownerId;
  const annId = await idOf(annVenue);
  const [last, now] = [monthStart(config, -1), monthStart(config)];
  const player = await newUser();
  const play = (date: string, totalAmount: number, over: object = {}) =>
    app.prisma.booking.create({
      data: { fieldId, userId: player.id, date: toDbDate(date), startMinute: 600, endMinute: 660, bufferMinutes: 0, totalAmount, status: 'COMPLETED', ...over },
    });
  await play(last, 100_000);
  await play(addDays(now, -1), 50_001);
  await play(addDays(last, 1), 70_000, { userId: null, guestName: 'By phone' });
  await play(addDays(last, 2), 70_000, { status: 'NO_SHOW' });
  await play(addDays(last, 3), 70_000, { status: 'CANCELLED' });
  await play(addDays(last, -1), 70_000);

  // Off: nothing is charged, nothing can be started, nothing is shown
  assert.equal((await call('GET', '/config')).body.serviceFee, false);
  assert.equal((await call('PUT', `/admin/owners/${annId}/service-fee`, { from: now.slice(0, 7) }, admin)).status, 409);
  assert.equal(await writeBills(app.prisma, config), 0);

  const paid = loadConfig({ ...env, SERVICE_FEE_MONTHLY: '200000', SERVICE_FEE_PERCENT: '2.5', SERVICE_FEE_DETAILS: 'Account 123' });
  const shop = await buildApp(paid, { sms });
  t.after(() => shop.close());
  const on = (method: Method, path: string, body?: object, token?: string) => call(method, path, body, token, shop);
  assert.equal((await on('GET', '/config')).body.serviceFee, true);
  assert.equal(await writeBills(app.prisma, paid), 0, 'a tariff alone charges nobody');
  assert.deepEqual((await on('GET', '/owner/service-fee', undefined, ann)).body, {
    tariff: { monthly: 200_000, percent: 2.5 }, from: null, details: 'Account 123', bills: [],
  });

  // Only a moderator decides, and never about a month that has ended
  const start = (from: string | null, who = admin) => on('PUT', `/admin/owners/${annId}/service-fee`, { from }, who);
  assert.equal((await start(now.slice(0, 7), ann)).status, 403);
  assert.equal((await start(last.slice(0, 7))).status, 400);
  assert.equal((await start('2027-13')).status, 422);
  assert.equal((await start(now.slice(0, 7))).status, 200);
  assert.equal(await writeBills(app.prisma, paid), 0, 'the first month has not ended');

  // As if the moderator had said so a month ago. The venue is new, so the monthly fee waits
  await app.prisma.owner.update({ where: { id: annId }, data: { feeFrom: toDbDate(last) } });
  assert.deepEqual((await Promise.all([writeBills(app.prisma, paid), writeBills(app.prisma, paid)])).sort(), [0, 1]);
  const [bill] = (await on('GET', '/owner/service-fee', undefined, ann)).body.bills;
  assert.deepEqual([bill.month, bill.bookings, bill.turnover, bill.venues, bill.amount, bill.status], [last.slice(0, 7), 2, 150_001, 0, 3_750, 'OPEN']);
  assert.deepEqual((await on('GET', '/owner/service-fee', undefined, bob)).body.bills, [], 'Bob is free');

  // With a venue that was there before, and written once: a new tariff does not reach back
  await app.prisma.serviceBill.deleteMany();
  await app.prisma.venue.update({ where: { id: annVenue }, data: { createdAt: new Date(toDbDate(last).getTime() - 1000) } });
  await writeBills(app.prisma, paid);
  await writeBills(app.prisma, { ...paid, SERVICE_FEE_MONTHLY: 999_999 });
  const open = (await on('GET', '/admin/service-fee', undefined, admin)).body;
  assert.deepEqual(open.bills.map((b: { amount: number; owner: { id: number } }) => [b.owner.id, b.amount]), [[annId, 203_750]]);
  assert.equal(open.owners.find((o: { id: number }) => o.id === annId).from, last.slice(0, 7));
  assert.equal((await on('GET', '/admin/service-fee', undefined, ann)).status, 403);

  // Paid, or written off. Once
  const billId = open.bills[0].id as number;
  assert.equal((await on('POST', `/admin/bills/${billId}/paid`, {}, ann)).status, 403);
  assert.equal((await on('POST', `/admin/bills/${billId}/paid`, {}, admin)).status, 200);
  assert.equal((await on('POST', `/admin/bills/${billId}/cancel`, {}, admin)).status, 404);
  assert.deepEqual((await on('GET', '/admin/service-fee', undefined, admin)).body.bills, []);
  assert.equal((await on('GET', '/owner/service-fee', undefined, ann)).body.bills[0].status, 'PAID');

  // The fee was off when the month ended: that month stays free, also when it comes back
  await app.prisma.serviceBill.deleteMany();
  assert.equal(await writeBills(app.prisma, config), 0);
  assert.equal(await writeBills(app.prisma, paid), 0);
  assert.equal((await start(null)).body.from, null);
});

test('another country: cents, summer time and no country code', async (t) => {
  const berlin = loadConfig({ ...env, TIMEZONE: 'Europe/Berlin', CURRENCY: 'EUR', CURRENCY_DECIMALS: '', COUNTRY: '', LANGUAGES: 'en', PAYMENTS: 'test', PAYMENT_REQUIRED: 'true', DEPOSIT_PERCENT: '50' });
  const shop = await buildApp(berlin, { sms });
  t.after(() => shop.close());
  const { body } = await call('GET', '/config', undefined, undefined, shop);
  assert.deepEqual([body.currency, body.currencyDecimals, body.callingCode, body.payment.required], ['EUR', 2, null, true]);
  const id = await newField({ pricePerHour: 2_550 });
  const user = await newUser();
  const made = await call('POST', '/bookings', booking({ fieldId: id, durationMinutes: 90, date: day(2) }), user.token, shop);
  assert.deepEqual([made.body.booking.totalAmount, made.body.payment.amount], [3_825, 1_913], 'payment is a must here');
});
