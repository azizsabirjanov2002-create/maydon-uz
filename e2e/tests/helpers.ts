import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

export const PASSWORD = 'correct horse battery';

let last = Date.now() % 10_000_000;
/** A number nobody has registered in this run. */
export const newPhone = () => `+99890${String(++last % 10_000_000).padStart(7, '0')}`;

/** Tomorrow on the venue's clock: every hour of it is still bookable. */
export function tomorrow(): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date());
  return new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
}

/** Checks the page as it stands and keeps a picture of it. */
export async function look(page: Page, info: TestInfo, name: string) {
  await page.mouse.move(0, 0);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.leaflet-tile:not(.leaflet-tile-loaded)')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `shots/${name}-${info.project.name}.png`, animations: 'disabled' });

  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways, `${name}: the page scrolls sideways`).toBeLessThanOrEqual(0);

  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const report = violations.map((v) => `${v.id}: ${v.help}\n${v.nodes.map((n) => `    ${n.target.join(' ')} ${n.html.slice(0, 160)}`).join('\n')}`);
  expect.soft(report, `${name}: accessibility`).toEqual([]);
}

export async function readCode(page: Page, phone: string): Promise<string> {
  let text = '';
  await expect(async () => {
    const res = await page.request.get(`http://127.0.0.1:3999/?to=${encodeURIComponent(phone)}`);
    expect(res.ok()).toBe(true);
    text = await res.text();
  }).toPass();
  return /\d{6}/.exec(text)![0];
}

/** Books as a new player straight through the API. */
export async function bookOnline(page: Page, venue: string, field: string, startTime: string, player: string) {
  const api = 'http://127.0.0.1:3000/api/v1';
  const phone = newPhone();
  const post = async (path: string, data: object, token = '') => {
    const res = await page.request.post(api + path, { data, headers: token ? { authorization: `Bearer ${token}` } : {} });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const { accessToken } = await post('/auth/register', { phone, password: PASSWORD, fullName: player });
  await post('/auth/phone/send-code', {}, accessToken);
  await post('/auth/phone/verify', { code: await readCode(page, phone) }, accessToken);
  const search = await page.request.get(`${api}/search?sportId=1&lat=39.6547&lng=66.9758&date=${tomorrow()}`);
  const { results } = (await search.json()) as { results: { venue: { name: string }; fields: { id: number; name: string }[] }[] };
  const fieldId = results.find((r) => r.venue.name === venue)?.fields.find((f) => f.name === field)?.id;
  await post('/bookings', { fieldId, date: tomorrow(), startTime, durationMinutes: 60 }, accessToken);
}

export async function register(page: Page, phone: string, name: string) {
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Phone').fill(phone);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
}
