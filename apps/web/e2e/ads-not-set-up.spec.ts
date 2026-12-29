import { expect, test } from '@playwright/test';
import { findOverflow } from './find-overflow.ts';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

test.describe('signed in', () => {
  test.use({ storageState: signedInState });

  test('a server without ad platforms says so', async ({ page }) => {
    await page.goto('/ads');
    await expect(
      page.getByRole('heading', { name: 'Show ads to the people in your lists' }),
    ).toBeVisible();
    await expect(page.getByText('Not set up on this server')).toHaveCount(3);
    await expect(
      page.getByText('Ad platforms need to be set up by whoever runs this server.'),
    ).toBeVisible();
    const connect = page.getByRole('button', { name: 'Connect LinkedIn' });
    await expect(connect).toBeDisabled();
    await expect(connect).toHaveAccessibleDescription('Not set up on this server');
    await connect.focus();
    await expect(connect).toBeFocused();
    await connect.press('Enter');
    await expect(page).toHaveURL('/ads');
    expect(await findWcagViolations(page)).toEqual([]);
    expect(await findOverflow(page)).toBe(0);
  });

  test('integrations say what is not set up', async ({ page, viewport }) => {
    await page.setViewportSize({ width: viewport?.width ?? 1280, height: 1800 });
    await page.goto('/settings/integrations');
    await expect(page.getByText('Not set up on this server')).toHaveCount(10);
    await expect(page.getByRole('button', { name: 'Connect Slack' })).toBeDisabled();
    expect(await findWcagViolations(page)).toEqual([]);
    expect(await findOverflow(page)).toBe(0);
  });
});

test('ads and integrations ask for a sign-in and lead back', async ({ page }) => {
  for (const address of ['/ads', '/ads/new', '/settings/integrations']) {
    await page.goto(address);
    await expect(page).toHaveURL(
      new RegExp(`/sign-in\\?redirect_url=${encodeURIComponent(address)}`),
    );
  }
});
