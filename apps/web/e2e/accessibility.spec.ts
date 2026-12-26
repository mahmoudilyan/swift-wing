import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const path of ['/', '/unknown-page']) {
  test(`${path} has no WCAG 2.2 AA violations`, async ({ page }) => {
    await page.goto(path);

    const { violations } = await new AxeBuilder({ page }).withTags(wcagTags).analyze();

    expect(violations).toEqual([]);
  });
}
