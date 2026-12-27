import { clerk, clerkSetup } from '@clerk/testing/playwright';
import { expect, test as setup } from '@playwright/test';
import { signedInState } from './signed-in-state.ts';

setup('request a Clerk testing token', async () => {
  await clerkSetup();
});

setup('save a signed-in session', async ({ page }) => {
  await clerkSetup();
  await page.goto('/');
  await clerk.signIn({ page, emailAddress: 'swiftwing+clerk_test@example.com' });
  await page.goto('/tables');
  await expect(page.getByRole('heading', { level: 1, name: 'Tables' })).toBeVisible();
  await page.context().storageState({ path: signedInState });
});
