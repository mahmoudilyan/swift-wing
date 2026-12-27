import { clerk } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';
import { findWcagViolations } from './wcag-violations.ts';

for (const { action, path, start } of [
  { action: 'Sign in', path: '/sign-in', start: '/sign-up' },
  { action: 'Sign up', path: '/sign-up', start: '/sign-in' },
]) {
  test(`${action} opens from the header`, async ({ page }) => {
    await page.goto(start);
    await page.getByRole('banner').getByRole('button', { name: action }).click();

    await expect(page).toHaveURL((url) => url.pathname === path);
    await expect(page).toHaveTitle(`${action} | Swiftwing`);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  });
}

test('a signed-in user gets the user menu and can sign out', async ({ page }) => {
  const header = page.getByRole('banner');
  await page.goto('/');
  await clerk.signIn({ page, emailAddress: 'swiftwing+clerk_test@example.com' });
  await page.goto('/tables');

  await expect(header.getByRole('button', { name: 'Sign in' })).toBeHidden();
  await header.getByRole('button', { name: 'Open user menu' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Sign in' }),
  ).toBeVisible();
});
