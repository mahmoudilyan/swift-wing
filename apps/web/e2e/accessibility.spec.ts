import { expect, test } from '@playwright/test';
import { waitForLanding } from './landing-stops.ts';
import { findWcagViolations } from './wcag-violations.ts';

for (const { path, title } of [
  { path: '/', title: 'Lead enrichment that finishes the list | Swiftwing' },
  { path: '/sign-in', title: 'Sign in | Swiftwing' },
  { path: '/sign-up', title: 'Sign up | Swiftwing' },
  { path: '/unknown-page', title: 'Page not found | Swiftwing' },
]) {
  test(`${path} has no WCAG 2.2 AA violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (path === '/') {
      await waitForLanding(page);
    }

    expect(await findWcagViolations(page)).toEqual([]);
  });
}
