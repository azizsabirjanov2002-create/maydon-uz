import { expect, test } from '@playwright/test';
import { bookOnline, look, newPhone, register, tomorrow } from './helpers.ts';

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

  // A player can find it now
  await admin.goto(`/?date=${tomorrow()}`);
  await expect(admin.getByRole('heading', { name: venue })).toBeVisible();
  await other.close();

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
