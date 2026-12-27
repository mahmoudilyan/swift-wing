import { expect, test } from '@playwright/test';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

test.use({ storageState: signedInState });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open organization switcher' }).click();
});

test('the workspace switcher offers a new workspace', async ({ page }) => {
  const switcher = page.getByRole('dialog', { name: 'Swiftwing Test is active' });

  await expect(switcher.getByRole('button', { name: 'Create organization' })).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
});

test('a workspace admin can invite members', async ({ page }) => {
  const knownClerkViolations = ['aria-required-parent'];
  await page.getByRole('button', { name: 'Manage' }).click();
  await expect(page.getByRole('button', { name: 'Leave organization' })).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);

  await page.getByRole('button', { name: 'Members' }).click();
  await expect(page.getByRole('button', { name: 'Invite' })).toBeVisible();
  await expect(page.getByRole('row', { name: 'swiftwing+clerk_test@example.com' })).toBeVisible();
  const violations = await findWcagViolations(page);
  expect(violations.map(({ id }) => id)).toEqual(knownClerkViolations);

  await page.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByRole('button', { name: 'Send invitations' })).toBeVisible();
});
