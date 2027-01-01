import { mkdirSync } from 'node:fs';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { newPhone, PASSWORD, readCode, tomorrow } from './helpers.ts';
import { textsOf } from './texts.ts';

/**
 * Every screen on phones of every size and in every language, with names as long as real ones. Looks for what a person would call broken.
 */
const PHONES = [
  { name: 'small', width: 320, height: 568 },
  { name: 'usual', width: 360, height: 740 },
  { name: 'large', width: 430, height: 932 },
  { name: 'sideways', width: 740, height: 360 },
];
const API = 'http://127.0.0.1:3000/api/v1';
const VENUE = 'Спорткомплекс «Йошлик» имени Амира Темура';
const FIELD = 'Большое футбольное поле с подогревом';

interface Account {
  role: string;
  accessToken: string;
  refreshToken: string;
}
let request: APIRequestContext;
let owner: Account;
let admin: Account;
let player: Account;
let venueId: number;
let fieldId: number;

async function send<T>(method: 'post' | 'put' | 'get', path: string, data?: object, who?: Account): Promise<T> {
  const res = await request[method](API + path, { data, headers: who ? { authorization: `Bearer ${who.accessToken}` } : {} });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}

test.beforeAll(async ({ playwright, browser }, info) => {
  if (info.project.name !== 'phone') return;
  mkdirSync('shots', { recursive: true });
  request = await playwright.request.newContext();
  const register = (kind: string, fullName: string, phone = newPhone()) =>
    send<Account>('post', `/auth${kind}/register`, { phone, password: PASSWORD, fullName });
  owner = await register('/owner', 'Абдурахмонова Мухаббатхон');
  admin = await send('post', '/auth/admin/login', { phone: process.env.ADMIN_PHONE, password: process.env.ADMIN_PASSWORD });
  const phone = newPhone();
  player = await register('', 'Мухаммадсодик Абдурахмонов', phone);
  await send('post', '/auth/phone/send-code', {}, player);
  const page = await browser.newPage();
  await send('post', '/auth/phone/verify', { code: await readCode(page, phone) }, player);
  await page.close();

  const day = { days: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, openTime: '07:00', closeTime: '23:30' })) };
  const addVenue = async () => {
    let first = 0;
    const { venue } = await send<{ venue: { id: number } }>('post', '/owner/venues', {
      name: VENUE, address: 'улица Мирзо Улугбека, 142, корпус 3', city: 'Samarkand', lat: 39.66, lng: 66.95,
      description: 'Поле с искусственной травой последнего поколения, раздевалки и душ.',
    }, owner);
    for (const name of [FIELD, 'Малое поле', 'Зал']) {
      const { field } = await send<{ field: { id: number } }>('post', `/owner/venues/${venue.id}/fields`, {
        sportCategoryId: 1, name, pricePerHour: 1_250_000, hasLighting: true, hasLockerRoom: true, hasShower: true, hasParking: true,
      }, owner);
      await send('put', `/owner/fields/${field.id}/schedule`, day, owner);
      await send('put', `/owner/fields/${field.id}/prices`, { rules: [{ days: [4, 5, 6], from: '18:00', to: '23:30', pricePerHour: 1_850_000 }, { days: [0, 1, 2, 3], from: '18:00', to: '23:30', pricePerHour: 1_650_000 }] }, owner);
      first ||= field.id;
    }
    await send('post', `/owner/venues/${venue.id}/submit`, {}, owner);
    return { venue: venue.id, field: first };
  };
  ({ venue: venueId, field: fieldId } = await addVenue());
  const { requests } = await send<{ requests: { id: number; venueId: number }[] }>('get', '/admin/moderation', undefined, admin);
  await send('post', `/admin/moderation/${requests.find((r) => r.venueId === venueId)!.id}/decision`, { decision: 'APPROVED' }, admin);
  await addVenue(); // stays in the queue for the moderator
  await send('put', '/owner/payment-account', { values: { shop: 'samarqand-yoshlik-sport-majmuasi', key: 'k' }, password: PASSWORD }, owner);
  await send('post', '/bookings', { fieldId, date: tomorrow(), startTime: '10:00', durationMinutes: 60 }, player);
  await send('post', '/bookings', { fieldId, date: tomorrow(), startTime: '12:00', durationMinutes: 90, payOnline: true }, player);
  await send('post', '/owner/bookings', { fieldId, date: tomorrow(), startTime: '14:00', durationMinutes: 60, guestName: 'Команда ветеранов «Динамо Самарканд»', weeks: 4 }, owner);
});

/** Bills appear once a month, so the pictures get made-up ones. */
const bill = { monthlyFee: 200_000, percent: 2.5, venues: 2, bookings: 148, turnover: 185_000_000, amount: 5_025_000, settledAt: null };
const month = (shift: number) => {
  const [y, m] = tomorrow().split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + shift, 1)).toISOString().slice(0, 7);
};
const tariff = { monthly: 200_000, percent: 2.5 };
const ownerBills = {
  tariff, from: month(-3), details: 'ООО «Майдон Сервис», счёт 1234, в назначении укажите свой телефон',
  bills: [
    { ...bill, id: 3, month: month(-1), status: 'OPEN' },
    { ...bill, id: 2, month: month(-2), status: 'PAID' },
    { ...bill, id: 1, month: month(-3), status: 'CANCELLED' },
  ],
};
const who = (id: number, fullName: string) => ({ id, fullName, phone: '+998901234567' });
const adminBills = {
  tariff, thisMonth: month(0),
  owners: [
    { ...who(1, 'Абдурахмонова Мухаббатхон'), from: month(-3), venues: [VENUE, 'Chorsu Arena'] },
    { ...who(2, 'Dilshod Karimov'), from: null, venues: ['Dilshod Sport'] },
  ],
  bills: [{ ...bill, id: 3, month: month(-1), status: 'OPEN', owner: who(1, 'Абдурахмонова Мухаббатхон') }],
};
const answer = (page: Page, path: string, json: object) =>
  page.route(`**/api/v1${path}`, (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json }));

/** What is wrong with the page as it stands. Runs in the browser. */
function faults(): string[] {
  const found: string[] = [];
  const dialog = document.querySelector('dialog[open]');
  const root = dialog ?? document.body;
  const width = document.documentElement.clientWidth;
  const say = (el: Element, what: string) =>
    found.push(`${what}: <${el.tagName.toLowerCase()}> "${(el.textContent || (el as HTMLInputElement).value || el.getAttribute('aria-label') || '').trim().slice(0, 50)}"`);
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('.sr-only, .leaflet-container, [hidden]');
  };
  /** Inside something that is meant to be swiped */
  const swiped = (el: Element | null): boolean => {
    for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p !== dialog) return true;
    }
    return false;
  };
  if (document.documentElement.scrollWidth > width) found.push('the page scrolls sideways');
  if (dialog && dialog.scrollWidth > dialog.clientWidth) found.push('the dialog scrolls sideways');

  for (const el of root.querySelectorAll('*')) {
    if (!shown(el) || el.closest('svg')) continue;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (!swiped(el) && (box.left < -1 || box.right > width + 1) && style.position !== 'absolute') say(el, 'sticks out of the screen');
    // Words wider than what holds them. An ellipsis is a decision, a cut is not.
    const text = el.matches('textarea, option') ? [] : [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
    for (const node of text) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const words = range.getBoundingClientRect();
      const holder = el.closest('button, a, label, .card, dialog, dd, p, h1, h2, h3, legend, summary') ?? el;
      const limit = holder.getBoundingClientRect();
      if (style.textOverflow !== 'ellipsis' && !el.closest('.truncate') && (words.right > limit.right + 1 || words.left < limit.left - 1)) say(el, 'words run over the edge');
    }
    const card = el.closest('.card');
    if (card && el !== card && el.matches('input, select, textarea, button') && !swiped(el) && style.position !== 'absolute') {
      const edge = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
      if (box.right > edge + 1) say(el, 'closer to the edge than its neighbours');
    }
    if (el.matches('input, select, textarea') && !el.matches('[type=checkbox], [type=radio], [type=date]')) {
      if (parseFloat(style.fontSize) < 16) say(el, 'iPhones zoom into fields with text smaller than 16px');
    }
    if (el.matches('button, select, a[href], input:not([type=radio], [type=checkbox]), textarea')) {
      // Links inside a sentence are as high as their line
      const inline = el.matches('a') && style.display === 'inline';
      if (!inline && (box.height < 39.5 || box.width < 39.5)) say(el, `hard to hit, ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
  }
  return [...new Set(found)];
}

test.describe('phones', () => {
  test.skip(({ isMobile }) => !isMobile, 'for phones');
  for (const lang of ['en', 'ru', 'uz'] as const) {
    for (const phone of PHONES) {
      test(`${phone.name}, ${lang}`, async ({ browser }, info) => {
        test.setTimeout(180_000);
        const t = textsOf(lang);
        const open = async (who?: Account) => {
          const { baseURL, timezoneId } = info.project.use;
          const context = await browser.newContext({ baseURL, timezoneId, locale: 'en-GB', viewport: phone, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true });
          await context.addInitScript(
            ([l, session]) => {
              localStorage.setItem('maydon.lang', l!);
              if (session) localStorage.setItem('maydon.session', session);
            },
            [lang, who ? JSON.stringify({ role: who.role, accessToken: who.accessToken, refreshToken: who.refreshToken }) : ''] as const,
          );
          return context.newPage();
        };
        const fits = async (page: Page, name: string) => {
          await page.waitForLoadState('networkidle');
          await expect(page.getByRole('status')).toHaveCount(0);
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: `shots/fit-${name}-${lang}-${phone.name}.jpg`, type: 'jpeg', quality: 70, animations: 'disabled' });
          expect.soft(await page.evaluate(faults), name).toEqual([]);
          // The end of the page must come out from under the bars at the bottom
          const hidden = await page.evaluate(() => {
            if (document.querySelector('dialog[open]')) return 0;
            window.scrollTo(0, document.documentElement.scrollHeight);
            const last = document.querySelector('main')!.lastElementChild!.getBoundingClientRect().bottom;
            const bars = [...document.querySelectorAll('nav, main *')].filter((el) => getComputedStyle(el).position === 'fixed' && el.getBoundingClientRect().height > 0);
            const top = Math.min(innerHeight, ...bars.map((b) => b.getBoundingClientRect().top));
            return Math.max(0, last - top);
          });
          expect.soft(hidden, `${name}: covered by the bar at the bottom`).toBeLessThanOrEqual(0);
          await page.evaluate(() => window.scrollTo(0, 0));
        };

        // ── A visitor
        const guest = await open();
        await guest.goto(`/?date=${tomorrow()}`);
        const card = guest.getByRole('listitem').filter({ hasText: VENUE }).first();
        await expect(card).toBeVisible();
        await fits(guest, 'search');
        await guest.getByRole('button', { name: t.map, exact: true }).click();
        await fits(guest, 'map');
        await guest.goto(`/?date=${tomorrow()}&sport=badminton`);
        await fits(guest, 'empty');
        await guest.goto('/login');
        await fits(guest, 'login');
        await guest.getByRole('button', { name: t.register }).click();
        await fits(guest, 'register');
        await guest.context().close();

        // ── A player
        const p = await open(player);
        await p.goto(`/venue/${venueId}?field=${fieldId}&date=${tomorrow()}&time=18:30`);
        await expect(p.getByRole('button', { name: t.book, exact: true })).toBeEnabled();
        await fits(p, 'venue');
        await p.getByRole('button', { name: t.book, exact: true }).click();
        await p.getByRole('dialog').getByText(t.payOnline, { exact: true }).click();
        await fits(p, 'confirm');
        await p.goto('/bookings');
        await expect(p.getByText(t.AWAITING_PAYMENT)).toBeVisible();
        await fits(p, 'bookings');
        await p.getByRole('button', { name: t.cancelBooking }).first().click();
        await fits(p, 'cancel');
        await p.goto('/pay/test?amount=1850000&about=' + encodeURIComponent(`${VENUE}, ${FIELD}`));
        await fits(p, 'pay-test');
        await p.context().close();

        // ── The owner
        const o = await open(owner);
        await o.goto('/owner');
        const region = o.getByRole('region', { name: FIELD });
        await expect(region).toBeVisible();
        await o.getByRole('button', { name: new RegExp(`^${Number(tomorrow().slice(8))}[ -]`) }).click();
        await expect(region.getByRole('button', { name: /Динамо/ })).toBeVisible();
        await fits(o, 'owner-day');
        await region.getByRole('button', { name: /Динамо/ }).click();
        await fits(o, 'owner-booking');
        await o.keyboard.press('Escape');
        await region.getByRole('button', { name: `20:00, ${t.free}` }).click();
        await o.getByLabel(t.every).selectOption({ index: 3 });
        await fits(o, 'owner-new-booking');
        await o.goto('/owner/venues');
        await expect(o.getByRole('link', { name: VENUE }).first()).toBeVisible();
        await fits(o, 'owner-venues');
        await o.goto(`/owner/venues/${venueId}`);
        await o.getByRole('button', { name: new RegExp(FIELD) }).click();
        await fits(o, 'owner-venue');
        await o.getByText(t.pricesHint).scrollIntoViewIfNeeded();
        await o.screenshot({ path: `shots/fit-owner-field-${lang}-${phone.name}.jpg`, type: 'jpeg', quality: 70 });
        await o.goto('/owner/payments');
        await expect(o.getByText(t.payConnected, { exact: true })).toBeVisible();
        await fits(o, 'owner-payments');
        await o.getByRole('button', { name: t.payReplace }).click();
        await fits(o, 'owner-payments-change');
        await o.getByRole('button', { name: t.close, exact: true }).click();
        await o.getByRole('button', { name: t.payDisconnect }).click();
        await fits(o, 'owner-payments-leave');
        await o.goto('/owner/payments');
        await o.getByRole('button', { name: t.payReplace }).click();
        await o.getByText('Uzum Bank', { exact: true }).click();
        await fits(o, 'owner-payments-uzum');
        await o.getByText('Click', { exact: true }).click();
        await fits(o, 'owner-payments-click');
        await answer(o, '/owner/service-fee', ownerBills);
        await o.goto('/owner/bills');
        await expect(o.getByText(t.feeHowToPay)).toBeVisible();
        await fits(o, 'owner-bills');
        await o.context().close();

        // ── The moderator
        const m = await open(admin);
        await m.goto('/admin');
        await expect(m.getByRole('button', { name: t.approve }).first()).toBeVisible();
        await fits(m, 'moderation');
        await answer(m, '/admin/service-fee', adminBills);
        await m.goto('/admin/bills');
        await expect(m.getByRole('button', { name: t.writeOff })).toBeVisible();
        await fits(m, 'bills');
        await m.getByRole('button', { name: t.markPaid }).click();
        await fits(m, 'bill-paid');
        await m.context().close();
      });
    }
  }
});

