import { expect, test } from '@playwright/test';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

test.use({ storageState: signedInState });

test('the account dialog is readable', async ({ page }) => {
  const knownClerkViolations = ['aria-required-parent'];
  await page.goto('/');
  await page.getByRole('button', { name: 'Open user menu' }).click();
  await page.getByRole('button', { name: 'Manage account' }).click();

  await expect(page.getByRole('button', { name: 'Update profile' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add email address' })).toBeVisible();
  const violations = await findWcagViolations(page);
  expect(violations.map(({ id }) => id)).toEqual(knownClerkViolations);
});
