import { clerk } from '@clerk/testing/playwright';
import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signedInState } from '../signed-in-state.ts';
import { prepareScenario } from './billing-api.ts';

export { expect };

const stripePage = '<!doctype html><html lang="en"><title>Stripe</title><h1>Stripe</h1></html>';

export const test = base.extend<{ openScenario: typeof prepareScenario }>({
  storageState: signedInState,
  openScenario: async ({ page }, provide) => {
    await page.route('https://*.stripe.com/**', (route) =>
      route.fulfill({ body: stripePage, contentType: 'text/html' }),
    );
    await page.goto('/lists');
    await expect(page).toHaveURL(/\/(lists|workspace-deleted)$/);
    await clerk.loaded({ page });
    await provide(prepareScenario);
  },
});

export const wide = { width: 1440, height: 900 };
export const phone = { width: 390, height: 844 };

export async function waitForStripe(page: Page, host: string) {
  await expect(page.getByRole('heading', { name: 'Stripe' })).toBeVisible();
  const address = new URL(page.url());
  expect(address.host).toBe(host);
  return address.href;
}

export function findNotice(page: Page) {
  return page.getByRole('main').getByRole('status');
}
