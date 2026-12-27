import { expect, test } from '@playwright/test';
import { findOverflow } from './find-overflow.ts';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

test.use({ storageState: signedInState });

test('without Stripe settings nothing can be bought', async ({ page }) => {
  await page.goto('/settings/plan');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 2 })).toHaveText([/^Credits in /]);
  await expect(
    main.getByText(
      'Plans and payments are not set up on this server. Whoever runs it can raise the allowance.',
    ),
  ).toBeVisible();
  await expect(main.getByRole('button')).toHaveCount(0);
  await expect(main.getByRole('link', { name: /buy|change|choose/i })).toHaveCount(0);
  expect(await findWcagViolations(page)).toEqual([]);
  expect(await findOverflow(page)).toBe(0);

  await page.goto('/settings/plan/buy');
  await expect(page).toHaveURL('/settings/plan');
  expect((await page.request.post('/webhooks/stripe', { data: {} })).status()).toBe(404);
});

test('without an SMTP server the emails cannot be chosen', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByText('Emails are not set up on this server.')).toBeVisible();
  const choices = page.getByRole('group', { name: 'Emails to you' }).getByRole('checkbox');
  await expect(choices).toHaveCount(4);
  for (const choice of await choices.all()) {
    await expect(choice).toBeDisabled();
  }
  expect(await findWcagViolations(page)).toEqual([]);
});
