import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { completePastBookings } from '../src/modules/bookings.js';
import { sendRefunds } from '../src/modules/payments.js';
import { sendReminders } from '../src/modules/reminders.js';
import { TestPaymentProvider } from '../src/shared/payments.js';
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
  const shop = await buildApp(paid, { sms, payments: provider });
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
  const f = await book('18:00');
  await press(f.body.payment.url, 'paid');
  const refund = provider.refund.bind(provider);
  provider.refund = async () => { throw new Error('provider down'); };
  assert.equal((await call('POST', `/bookings/${f.body.booking.id}/cancel`, {}, user.token, shop)).status, 200);
  provider.refund = refund;
  assert.deepEqual(await Promise.all([1, 2].map(() => sendRefunds(app.prisma, provider, app.log))).then((n) => n.sort()), [0, 1]);

  // The provider does not answer: no booking is left behind
  provider.createCheckout = async () => { throw new Error('provider down'); };
  assert.equal((await book('20:00')).body.error, 'PAYMENT_UNAVAILABLE');
  assert.equal((await book('20:00', { payOnline: false })).status, 201);
  // Where payment is off, nobody can ask for it
  assert.equal((await call('POST', '/bookings', booking({ fieldId: id, startTime: '21:00', payOnline: true }), user.token)).status, 400);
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
