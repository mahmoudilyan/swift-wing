import { expect, test } from '@playwright/test';

for (const { action, path } of [
  { action: 'Sign in', path: '/sign-in' },
  { action: 'Sign up', path: '/sign-up' },
]) {
  test(`${action} opens from the header`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('banner').getByRole('button', { name: action }).click();

    await expect(page).toHaveURL((url) => url.pathname === path);
    await expect(page).toHaveTitle(`${action} | Swiftwing`);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  });
}
