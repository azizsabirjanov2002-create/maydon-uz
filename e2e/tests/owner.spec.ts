import { expect, test } from '@playwright/test';
import { bookOnline, look, newPhone, PASSWORD, register, tomorrow } from './helpers.ts';

test('an owner adds a venue, a moderator approves it, and the day fills up', async ({ page, browser }, info) => {
  const venue = info.project.name === 'phone' ? 'Chorsu Arena' : 'Dilshod Sport';
  await page.goto('/login?role=OWNER');
  await register(page, newPhone(), 'Test Owner');
  await expect(page.getByRole('heading', { name: 'Add your first venue' })).toBeVisible();
  await look(page, info, 'owner-empty');

  await page.getByRole('link', { name: 'Add a venue' }).click();
  await page.getByLabel('Name', { exact: true }).fill(venue);
  await page.getByLabel('Address').fill('Test street 5');
  await page.getByLabel('City').fill('Samarkand');
  const map = page.locator('.leaflet-container');
  await expect(map).toBeVisible();
  await map.click({ position: { x: 60, y: 60 } });
  await expect(page.getByText('39.65470, 66.97580')).toHaveCount(0);
  await look(page, info, 'venue-new');
  await page.getByRole('button', { name: 'Create' }).click();

  for (const [name, price] of [['Pitch 1', '180000'], ['Pitch 2', '150000']] as const) {
    const another = page.getByRole('button', { name: 'Add a field' });
    if (name === 'Pitch 2') await another.click();
    await page.getByLabel('Field name').fill(name);
    await page.getByLabel(/^Price per hour/).first().fill(price);
    await page.getByLabel('Lighting').check();
    if (name === 'Pitch 1') {
      await look(page, info, 'field-new');
      await page.getByRole('button', { name: 'Add a price' }).click();
      const rule = page.getByRole('group', { name: 'Prices by time 1' });
      await rule.getByLabel(/^Price per hour/).fill('220000');
      await rule.getByRole('button', { name: 'Mon' }).click();
      await rule.scrollIntoViewIfNeeded();
      await look(page, info, 'field-prices');
      await rule.getByRole('button', { name: 'Mon' }).click();
    }
    await page.locator('form').filter({ has: page.getByLabel('Field name') }).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByText('The venue is in review.')).toBeVisible();
  await look(page, info, 'venue-submitted');

  // The moderator works in a browser of their own
  const { baseURL, viewport, deviceScaleFactor, isMobile, hasTouch, locale } = info.project.use;
  const other = await browser.newContext({ baseURL, viewport, deviceScaleFactor, isMobile, hasTouch, locale: locale ?? 'en-GB' });
  const admin = await other.newPage();
  await admin.goto('/login?role=ADMIN');
  await admin.getByLabel('Phone').fill(process.env.ADMIN_PHONE!);
  await admin.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);
  await admin.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  const request = admin.getByRole('listitem').filter({ has: admin.getByRole('heading', { name: venue }) });
  await expect(request).toBeVisible();
  await look(admin, info, 'moderation');
  await request.getByRole('button', { name: 'Approve' }).click();
  await expect(request).toHaveCount(0);

  // The service is free until the moderator says otherwise, and the owner sees it
  const fee = page.getByRole('region', { name: 'Fee for the service' });
  await page.goto('/owner/bills');
  await expect(fee.getByText('The service is free for you now.')).toBeVisible();
  await admin.getByRole('link', { name: 'Bills' }).filter({ visible: true }).click();
  const mine = admin.getByRole('region', { name: 'Who pays' }).getByRole('listitem').filter({ hasText: venue });
  await expect(mine.getByText('Free', { exact: true })).toBeVisible();
  await mine.getByRole('button', { name: 'Charge', exact: true }).click();
  await expect(mine.getByText(/^First month with a fee/)).toBeVisible();
  await page.reload();
  await expect(fee.getByText(/^First month with a fee/)).toBeVisible();
  await expect(page.getByText('No bills yet')).toBeVisible();
  await mine.getByRole('button', { name: 'Make free' }).click();
  await expect(mine.getByText('Free', { exact: true })).toBeVisible();

  // A player can find it now
  await admin.goto(`/?date=${tomorrow()}`);
  await expect(admin.getByRole('heading', { name: venue })).toBeVisible();
  await admin.getByRole('link', { name: venue }).first().click();
  await admin.waitForURL(/\/venue\//);
  await expect(admin.getByRole('heading', { name: venue })).toBeVisible();

  // Until the owner connects an account, players pay at the venue. Then online, straight to the owner
  const venueId = /venue\/(\d+)/.exec(admin.url())![1];
  const paysOnline = async () => {
    const res = await page.request.get(`http://127.0.0.1:3000/api/v1/venues/${venueId}`);
    return ((await res.json()) as { venue: { paysOnline: boolean } }).venue.paysOnline;
  };
  expect(await paysOnline()).toBe(false);
  await other.close();
  await page.getByRole('link', { name: 'Payments' }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'Payments' })).toBeVisible();
  await look(page, info, 'owner-payments');
  // Each service asks for things of its own
  await page.getByText('Click', { exact: true }).click();
  await expect(page.getByLabel('Merchant user ID')).toBeVisible();
  await expect(page.getByLabel('Shop number')).toHaveCount(0);
  await look(page, info, 'owner-payments-click');
  await page.getByText('Test', { exact: true }).click();
  await page.getByLabel('Shop number').fill('arena-1');
  await page.getByLabel('Secret key').fill('my-secret-key');
  await page.getByLabel('Your password on this site').fill('not my password');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('The password is wrong.')).toBeVisible();
  await page.getByLabel('Your password on this site').fill(PASSWORD);
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('heading', { name: 'Account connected' })).toBeVisible();
  await expect(page.getByLabel('Address for notifications')).toHaveValue(/\/api\/v1\/payments\/webhook\/[0-9a-f]{48}$/);
  expect(await page.content()).not.toContain('my-secret-key');
  // Money that only the seller can give back, as with Payme. The test service does it by itself, so this answer is made up
  await page.route('**/owner/refunds', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { refunds: [{ id: 1, amount: 75_000, date: tomorrow(), startTime: '18:00', venue, field: 'Pitch 1', customer: { fullName: 'Aziza Karimova', phone: '+998901234567' } }] },
    }),
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Give back to players' })).toBeVisible();
  await look(page, info, 'owner-payments-connected');
  await page.unroute('**/owner/refunds');
  expect(await paysOnline()).toBe(true);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await look(page, info, 'owner-payments-disconnect');
  await page.getByRole('dialog').getByLabel('Your password on this site').fill(PASSWORD);
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByRole('heading', { name: 'Connect', exact: true })).toBeVisible();
  expect(await paysOnline()).toBe(false);

  await bookOnline(page, venue, 'Pitch 1', '16:00', 'Aziza Karimova');

  // The owner's day: a phone booking, a walk-in and a closure
  await page.goto('/owner');
  await expect(page.getByRole('region', { name: 'Pitch 1' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^${Number(tomorrow().slice(8))} `) }).click();
  const field = (name: string) => page.getByRole('region', { name });
  await field('Pitch 1').getByRole('button', { name: '18:00, free' }).click();
  await look(page, info, 'owner-new-booking');
  await page.getByLabel('Guest name').fill('Jasur');
  await page.getByLabel(/^Guest phone/).fill(newPhone());
  await page.getByLabel('How long').selectOption({ label: '18:00–19:30' });
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(field('Pitch 1').getByRole('button', { name: /Jasur/ })).toBeVisible();

  await field('Pitch 2').getByRole('button', { name: '20:00, free' }).click();
  await page.getByLabel('Guest name').fill('Malika, 10 people');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(field('Pitch 2').getByRole('button', { name: /Malika/ })).toBeVisible();

  // A team that plays every week. The second try finds its own bookings in the way
  const everyWeek = async (time: string) => {
    await field('Pitch 2').getByRole('button', { name: `${time}, free` }).click();
    await page.getByLabel('Guest name').fill('Veterans FC');
    await page.getByLabel('Repeat').selectOption({ index: 2 });
  };
  await everyWeek('14:00');
  await look(page, info, 'owner-weekly');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(field('Pitch 2').getByRole('button', { name: /Veterans/ })).toBeVisible();
  await field('Pitch 2').getByRole('button', { name: /Veterans/ }).click();
  await expect(page.getByRole('dialog').getByText('Every week')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await page.getByRole('button', { name: 'Cancel this booking?' }).click();
  await expect(field('Pitch 2').getByRole('button', { name: /Veterans/ })).toHaveCount(0);
  await everyWeek('14:00');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/^Not free on:/)).toBeVisible();
  await look(page, info, 'owner-weekly-taken');
  await page.getByRole('button', { name: 'Book the other days' }).click();
  await expect(field('Pitch 2').getByRole('button', { name: /Veterans/ })).toBeVisible();

  await field('Pitch 2').getByRole('button', { name: '16:00, free' }).click();
  await page.getByText('Close time', { exact: true }).click();
  await page.getByLabel(/^Reason/).fill('Cleaning');
  await page.getByLabel('How long').selectOption({ label: '16:00–18:00' });
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(field('Pitch 2').getByRole('button', { name: 'Cleaning' })).toBeVisible();
  await expect(field('Pitch 1').getByRole('button', { name: /Aziza Karimova/ })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: new RegExp(`^${Number(tomorrow().slice(8))} `) }).click();
  await expect(field('Pitch 1').getByRole('button', { name: /Jasur/ })).toBeInViewport();
  await expect(field('Pitch 2').getByRole('button', { name: '17:30, free' })).toHaveCount(0);
  await look(page, info, 'owner-day');

  await field('Pitch 1').getByRole('button', { name: /Jasur/ }).click();
  await look(page, info, 'owner-booking');
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await page.getByRole('button', { name: 'Cancel this booking?' }).click();
  await expect(field('Pitch 1').getByRole('button', { name: '18:00, free' })).toBeVisible();

  await field('Pitch 2').getByRole('button', { name: 'Cleaning' }).click();
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(field('Pitch 2').getByRole('button', { name: '16:00, free' })).toBeVisible();
  await page.goto('/owner/venues');
  await expect(page.getByRole('link', { name: venue })).toBeVisible();
  await look(page, info, 'owner-venues');
});
