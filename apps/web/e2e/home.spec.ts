import { expect, test } from '@playwright/test';

test('introduces the product and links to its source', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle('Swiftwing');
  await expect(page.getByRole('heading', { level: 1, name: 'Swiftwing' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View the source code' })).toHaveAttribute(
    'href',
    'https://github.com/mahmoudilyan/swift-wing',
  );
});

test('answers an unknown address with a titled 404 page', async ({ page }) => {
  const response = await page.goto('/unknown-page');

  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle('Page not found | Swiftwing');
});
