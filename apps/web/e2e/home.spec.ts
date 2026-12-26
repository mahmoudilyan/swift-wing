import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('introduces the product and links to its source', async ({ page }) => {
  await expect(page).toHaveTitle('Swiftwing');
  await expect(page.getByRole('heading', { level: 1, name: 'Swiftwing' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View the source code' })).toHaveAttribute(
    'href',
    'https://github.com/mahmoudilyan/swift-wing',
  );
});

test('has no WCAG 2.2 AA violations', async ({ page }) => {
  const { violations } = await new AxeBuilder({ page }).withTags(wcagTags).analyze();

  expect(violations).toEqual([]);
});
