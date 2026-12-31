import { expect, test } from '@playwright/test';
import { look } from './helpers.ts';

// The same code, other settings: nothing of the first place may shine through.
test('an installation in Berlin counts in euros, on Berlin time, in English only', async ({ page }, info) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Berlin Courts');
  await expect(page.getByLabel('Where').locator('option:checked')).toHaveText('Berlin');
  await expect(page.getByLabel('Language')).toBeHidden();
  await page.getByRole('group', { name: 'When' }).getByRole('button').nth(1).click();
  await expect(page.getByRole('heading', { name: 'Central Arena' })).toBeVisible();
  await expect(page.getByText('from €32')).toBeVisible();
  await look(page, info, 'berlin');
  await expect(page.locator('body')).not.toContainText(/UZS|сум|Samarkand|\+998/);
  await page.goto('/login');
  await expect(page.getByLabel('Phone')).toHaveValue('+49 ');
});
