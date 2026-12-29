import { clerk } from '@clerk/testing/playwright';
import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';
import { findOverflow } from '../find-overflow.ts';
import { signedInState } from '../signed-in-state.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { clearLists, fillLists, shareFilledLists, turnSearchOff } from './lists-api.ts';

export { expect };

const scenarios = {
  clear: clearLists,
  fill: fillLists,
  shareFilled: shareFilledLists,
  turnSearchOff,
};

export const test = base.extend<{ prepare: typeof scenarios }>({
  storageState: signedInState,
  viewport: { width: 1440, height: 900 },
  prepare: async ({ page }, provide) => {
    await page.goto('/lists');
    await clerk.loaded({ page });
    await provide(scenarios);
  },
});

const wide = { width: 1440, height: 900 };
export const phone = { width: 390, height: 844 };

const nothingBehindTabs = 3000;
const sizes = [
  wide,
  { width: 768, height: 1024 },
  { width: 390, height: nothingBehindTabs },
  { width: 320, height: nothingBehindTabs },
];

export async function expectAccessible(page: Page) {
  const before = page.viewportSize() ?? wide;
  for (const size of sizes) {
    await page.setViewportSize(size);
    const where = `at ${size.width} px`;
    expect(await findWcagViolations(page), where).toEqual([]);
    expect(await findOverflow(page), where).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize(before);
}

export function findRows(page: Page, label = 'Lists') {
  return page.getByRole('region', { name: label, exact: true }).getByRole('row');
}
