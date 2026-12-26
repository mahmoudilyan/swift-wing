import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const { path, title } of [
  { path: '/', title: 'Swiftwing' },
  { path: '/sign-in', title: 'Sign in | Swiftwing' },
  { path: '/sign-up', title: 'Sign up | Swiftwing' },
  { path: '/unknown-page', title: 'Page not found | Swiftwing' },
]) {
  test(`${path} has no WCAG 2.2 AA violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const { violations } = await new AxeBuilder({ page }).withTags(wcagTags).analyze();

    expect(violations).toEqual([]);
  });
}
