import { clerk } from '@clerk/testing/playwright';
import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signedInState } from '../signed-in-state.ts';
import { prepareAds, setSignIn } from './ads-api.ts';
import type { PlatformName } from './ads-api.ts';

export { expect };

const platforms: PlatformName[] = [
  ...(['linkedin', 'meta', 'google_ads'] as const),
  ...(['hubspot', 'slack', 'calendly'] as const),
];

export const test = base.extend<{ openScenario: typeof prepareAds }>({
  storageState: signedInState,
  openScenario: async ({ page }, provide) => {
    await page.goto('/lists');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await clerk.loaded({ page });
    await provide(prepareAds);
    for (const platform of platforms) {
      await setSignIn({ platform });
    }
  },
});

export const wide = { width: 1440, height: 900 };
export const phone = { width: 390, height: 844 };

export function findRow(page: Page, name: RegExp | string) {
  return page.getByRole('region', { name: 'Ad audiences' }).getByRole('row', { name });
}
