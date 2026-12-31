import { expect, test } from '@playwright/test';
import { look, newPhone, PASSWORD, readCode, register, tomorrow } from './helpers.ts';

test('a player finds a time, signs up, books it and cancels', async ({ page }, info) => {
  await page.goto('/');
  // Late in the evening nothing is left for today, so look at tomorrow
  await page.getByRole('group', { name: 'When' }).getByRole('button').nth(1).click();
  await expect(page).toHaveURL(new RegExp(`date=${tomorrow()}`));
  await expect(page.getByRole('heading', { name: 'Central Arena' })).toBeVisible();
  await look(page, info, 'search');

  const time = page.getByRole('listitem').filter({ hasText: 'Central Arena' }).getByRole('link', { name: /^\d\d:\d\d$/ }).nth(2);
  const start = (await time.textContent())!.trim();
  await time.click();

  await expect(page.getByRole('heading', { name: 'Central Arena' })).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(`^${start}`) })).toHaveAttribute('aria-pressed', 'true');
  await look(page, info, 'venue');

  await page.getByRole('button', { name: 'Sign in to book' }).click();
  await look(page, info, 'login');
  const phone = newPhone();
  await register(page, phone, 'Test Player');

  await expect(page.getByRole('heading', { name: 'Confirm your phone' })).toBeVisible();
  const code = await readCode(page, phone);
  const wrong = code === '000000' ? '111111' : '000000';
  await page.getByLabel('Code from the SMS').fill(wrong);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'wrong' })).toBeVisible();
  await look(page, info, 'verify');
  await page.getByLabel('Code from the SMS').fill(code);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();

  // Back at the venue with the same time still chosen
  await expect(page.getByRole('button', { name: new RegExp(`^${start}`) })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await look(page, info, 'confirm');
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Booked' })).toBeVisible();
  await look(page, info, 'booked');
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  expect((await file).suggestedFilename()).toMatch(/\.ics$/);

  await page.getByRole('button', { name: 'All my bookings' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Central Arena' })).toContainText(start);
  await look(page, info, 'bookings');

  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await look(page, info, 'cancel');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.getByRole('heading', { name: 'No bookings yet' })).toBeVisible();
  await page.getByText('Past', { exact: true }).click();
  await expect(page.getByText('Cancelled')).toBeVisible();
});

test('filters survive a reload, and an empty search offers the next day', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByLabel('Where').locator('option:checked')).toHaveText('Samarkand');
  await page.getByRole('button', { name: 'Badminton' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing is free at this time' })).toBeVisible();
  await look(page, info, 'empty');
  await page.getByRole('button', { name: 'Look at the next day' }).click();
  await expect(page).toHaveURL(new RegExp(`date=${tomorrow()}`));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Badminton' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(new RegExp(`date=${tomorrow()}`));
});

test('a player pays a deposit online: declined first, then paid', async ({ page }, info) => {
  await page.goto('/login');
  const phone = newPhone();
  await register(page, phone, 'Paying Player');
  await page.getByLabel('Code from the SMS').fill(await readCode(page, phone));
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.waitForURL('/');

  await page.goto(`/?date=${tomorrow()}`);
  await page.getByRole('heading', { name: 'Central Arena' }).getByRole('link').click();
  // The evening costs more, so prices stand under the times
  const evening = page.getByRole('button', { name: info.project.name === 'phone' ? /^21:00/ : /^20:00/ });
  await expect(evening).toContainText('250,000');
  await evening.click();
  await look(page, info, 'venue-prices');
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await page.getByText('Pay online', { exact: true }).click();
  await expect(page.getByText('UZS 75,000 now, the rest at the venue')).toBeVisible();
  await look(page, info, 'pay-choice');
  await page.getByRole('button', { name: 'Go to payment' }).click();

  await expect(page.getByRole('heading', { name: 'Test payment' })).toBeVisible();
  await look(page, info, 'pay-test');
  await page.getByRole('button', { name: 'Decline' }).click();
  await expect(page.getByText('The payment did not go through.')).toBeVisible();
  await look(page, info, 'pay-declined');
  await page.getByRole('button', { name: 'Go to payment' }).click();
  await page.getByRole('button', { name: 'Pay UZS 75,000' }).click();
  await expect(page.getByText('Confirmed')).toBeVisible();
  await expect(page.getByText('Paid UZS 75,000')).toBeVisible();
  await look(page, info, 'pay-done');

  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
  await page.getByText('Past', { exact: true }).click();
  await expect(page.getByText('UZS 75,000 returned')).toBeVisible();
});

test('the map shows prices of the found venues', async ({ page }, info) => {
  await page.goto(`/?date=${tomorrow()}`);
  await page.getByRole('button', { name: 'Map' }).click();
  const pin = page.getByTitle(/^Central Arena, /);
  await expect(pin.getByText('UZS 160,000')).toBeVisible();
  await look(page, info, 'map');
  await pin.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Central Arena' })).toBeVisible();
});

test('every screen speaks three languages', async ({ page }, info) => {
  for (const [lang, title] of [['uz', 'Boʻsh'], ['ru', 'Свободно'], ['en', 'Available']] as const) {
    await page.goto(`/?date=${tomorrow()}`);
    await page.getByLabel('language').selectOption(lang);
    await expect(page.getByText(`${title}: `)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await look(page, info, `search-${lang}`);
    await page.getByRole('heading', { name: 'Central Arena' }).getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Central Arena' })).toBeVisible();
    await look(page, info, `venue-${lang}`);
  }
});

test('mistakes are explained', async ({ page }, info) => {
  await page.goto('/login');
  await page.getByLabel('Phone').fill(newPhone());
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Wrong phone or password' })).toBeVisible();
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.goto('/venue/999999');
  await expect(page.getByRole('alert').first()).toBeVisible();
  await look(page, info, 'gone');
  await page.goto('/bookings');
  await expect(page).toHaveURL(/\/login\?role=USER&next=%2Fbookings/);
});
