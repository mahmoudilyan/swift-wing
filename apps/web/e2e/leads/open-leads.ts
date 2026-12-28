import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';
import { findOverflow } from '../find-overflow.ts';
import { signedInState } from '../signed-in-state.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { startAnswers } from './example-api.ts';
import type { Answers } from './example-api.ts';

export { expect };

export const wide = { width: 1440, height: 900 };
export const phone = { width: 390, height: 844 };

type Fixtures = { open: (answers: Answers, address: string) => Promise<void> };

export const test = base.extend<Fixtures>({
  storageState: signedInState,
  viewport: wide,
  timezoneId: 'UTC',
  open: async ({ page }, provide) => {
    await provide(async (answers, address) => {
      await startAnswers(answers);
      await page.goto(address);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });
  },
});

export async function expectAccessible(page: Page) {
  expect(await findWcagViolations(page)).toEqual([]);
  expect(await findOverflow(page)).toBeLessThanOrEqual(0);
}

export const findRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('rowheader', { name }) });

export const findBar = (page: Page) => page.getByRole('region', { name: 'Run', exact: true });

export const activePlace = (page: Page) =>
  page.evaluate(() => {
    const cell = document.activeElement?.closest('td, th');
    const row = cell?.parentElement;
    return cell instanceof HTMLTableCellElement
      ? `${row?.getAttribute('aria-rowindex') ?? ''}:${cell.cellIndex + 1}`
      : 'outside';
  });
