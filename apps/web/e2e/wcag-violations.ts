import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { waitForFades } from './wait-for-fades.ts';

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export async function findWcagViolations(page: Page) {
  await waitForFades(page);
  const { violations } = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return violations;
}
