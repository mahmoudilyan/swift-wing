import type { BrowserContext, Page } from '@playwright/test';
import { signedInState } from '../signed-in-state.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { setSignIn } from './ads-api.ts';
import type { PlatformName } from './ads-api.ts';
import { expect, phone, test, wide } from './open-ads.ts';

const accounts = '/settings/integrations';

function findPlatform(page: Page, button: string) {
  return page.getByRole('main').getByRole('button', { name: button });
}

function findConnected(page: Page, name: string) {
  return page.getByRole('main').getByRole('link', { name, exact: true });
}

function findDisconnect(page: Page) {
  return page.getByRole('complementary').getByRole('button', { name: 'Disconnect' });
}

async function pressAndWaitForWindow(context: BrowserContext, press: () => Promise<void>) {
  const opened = context.waitForEvent('page');
  await press();
  const popup = await opened;
  if (!popup.isClosed()) {
    await popup.waitForEvent('close');
  }
}

test('an ad platform is connected in its own window, then its account is chosen', async ({
  context,
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ accounts: [] });
  await page.goto('/ads');

  await pressAndWaitForWindow(context, () => findPlatform(page, 'Connect LinkedIn').click());

  const dialog = page.getByRole('dialog', { name: 'Choose a LinkedIn ad account' });
  await expect(dialog).toContainText('Signed in as Ines Falk');
  await expect(page).toHaveURL(/\/ads\/connect\/[0-9a-f-]+$/);
  await expect(dialog.getByRole('radio', { checked: true })).toHaveAccessibleName(
    /Kestrel Robotics EMEA/,
  );
  await expect(dialog).toContainText('508211946, billed in euros');
  await expect(dialog).toContainText("It can't make ads or spend your budget");
  expect(await findWcagViolations(page)).toEqual([]);

  await dialog.getByRole('button', { name: 'Connect account' }).press('Enter');
  await expect(page).toHaveURL('/ads/new');
  await expect(page.getByRole('status').filter({ hasText: 'LinkedIn is connected' })).toHaveCount(
    1,
  );
});

for (const [platform, name] of [
  ['meta', 'Meta'],
  ['google_ads', 'Google Ads'],
  ['hubspot', 'HubSpot'],
  ['slack', 'Slack'],
  ['calendly', 'Calendly'],
] satisfies [PlatformName, string][]) {
  test(`${name} connects from the settings`, async ({ context, page, openScenario }) => {
    await page.setViewportSize(wide);
    await openScenario({ accounts: [], hasLists: false });
    await page.goto(accounts);
    await pressAndWaitForWindow(context, () => findPlatform(page, `Connect ${name}`).click());
    if (platform === 'meta' || platform === 'google_ads') {
      await page.getByRole('button', { name: 'Connect account' }).click();
    }
    await expect(findConnected(page, name)).toBeVisible();
    await expect(page).toHaveURL(accounts);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });
}

test('a phone and a page without a window sign in where they are', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(phone);
  await openScenario({ accounts: [], hasLists: false });
  await page.goto(accounts);
  await findPlatform(page, 'Connect Slack').click();
  await expect(findConnected(page, 'Slack')).toBeVisible();

  await page.setViewportSize(wide);
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.goto(accounts);
  await findPlatform(page, 'Connect HubSpot').click();
  await expect(findConnected(page, 'HubSpot')).toBeVisible();
  await expect(page).toHaveURL(accounts);
});

test('without scripts the sign-in ends on the page it started from', async ({
  browser,
  openScenario,
}) => {
  await openScenario({ accounts: [], hasLists: false });
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: signedInState,
  });
  const page = await context.newPage();
  await page.goto(accounts);
  await findPlatform(page, 'Connect Slack').click();
  await expect(findConnected(page, 'Slack')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(accounts);
  await context.close();
});

test('cancelling at the platform says nothing, a missing permission says what to do', async ({
  context,
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ accounts: [] });
  await page.goto('/ads');
  const connect = findPlatform(page, 'Connect LinkedIn');

  await setSignIn({ platform: 'linkedin', outcome: 'cancelled' });
  await pressAndWaitForWindow(context, () => connect.click());
  await expect(connect).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await setSignIn({ platform: 'linkedin', withheldScopes: ['rw_dmp_segments'] });
  await pressAndWaitForWindow(context, () => connect.click());
  await expect(page.getByRole('alert')).toContainText(
    "LinkedIn didn't give Swiftwing permission to manage audiences. Try again and allow everything it asks for.",
  );
  expect(await findWcagViolations(page)).toEqual([]);
});

test('a sign-in that has expired or was used says so', async ({ page, openScenario }) => {
  await openScenario({ accounts: [], hasLists: false });
  await page.goto('/connect/linkedin/callback?state=unknown&code=unknown');
  await expect(page).toHaveURL(accounts);
  await expect(page.getByRole('alert')).toContainText('This sign-in has expired. Try again.');

  await page.goto('/ads/connect/7f0f6f5e-8f3a-4c39-9f5b-0f5f0f0f0f0f');
  await expect(page.getByRole('dialog')).toContainText('This sign-in does not exist.');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL('/ads');
});

test('a person without accounts can cancel or sign in as somebody else', async ({
  context,
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ accounts: [], hasLists: false });
  await setSignIn({ platform: 'linkedin', linkedinAccounts: [] });
  await page.goto('/ads');
  await pressAndWaitForWindow(context, () => findPlatform(page, 'Connect LinkedIn').click());
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('This person has no LinkedIn ad accounts they can manage.');

  await setSignIn({
    platform: 'linkedin',
    linkedinAccounts: Array.from({ length: 8 }, (_, index) => ({
      id: `50000000${index}`,
      name: `Account ${index}`,
      currency: 'USD',
      state: index === 0 ? ('view_only' as const) : ('open' as const),
    })),
  });
  await pressAndWaitForWindow(context, () =>
    dialog.getByRole('button', { name: 'Use another person' }).click(),
  );
  await expect(dialog.getByRole('radio')).toHaveCount(8);
  await expect(dialog.getByRole('radio', { name: /Account 0/ })).toBeDisabled();
  await expect(dialog).toContainText('View only');
  await dialog.getByRole('searchbox', { name: 'Search accounts' }).fill('account 7');
  await expect(dialog.getByRole('radio')).toHaveCount(1);
  expect(await findWcagViolations(page)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/ads');
  await expect(findPlatform(page, 'Connect LinkedIn')).toBeVisible();
});

test('an account is disconnected after saying what stops', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  await openScenario({ hasAudiences: true });
  await page.goto(`${accounts}?connected=linkedin`);
  const connected = page.getByRole('status').filter({ hasText: 'LinkedIn is connected' });
  await expect(connected).toHaveCount(1);
  await expect(page.getByText('Kestrel Robotics EMEA. 3 audiences')).toBeVisible();
  await findConnected(page, 'LinkedIn').press('Enter');
  await expect(page).toHaveURL(`${accounts}/linkedin`);
  await findDisconnect(page).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Disconnect LinkedIn?' });
  await expect(dialog).toContainText(
    '3 audiences stop updating. People already in them stay there, and your ads keep running.',
  );
  expect(await findWcagViolations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(findDisconnect(page)).toBeFocused();

  await findDisconnect(page).press('Enter');
  await dialog.getByRole('button', { name: 'Disconnect' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('LinkedIn is disconnected.')).toBeVisible();
  await expect(connected).toHaveCount(0);
  await expect(page.getByText(/open Permitted services in your LinkedIn settings/)).toBeVisible();
  await expect(findPlatform(page, 'Connect LinkedIn')).toBeVisible();

  await page.goto('/ads');
  await expect(page.getByText('LinkedIn is disconnected')).toBeVisible();
  await expect(page.getByText(/^3 audiences stopped updating on \d+ \w+\.$/)).toBeVisible();
});

test('signing in again removes the notice and starts the audiences', async ({
  context,
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ hasAudiences: true, changes: ['meta_signed_out'] });
  await page.goto('/ads');
  await expect(page.getByText('Meta signed you out')).toHaveCount(1);
  await expect(page.getByText(/^2 audiences stopped updating on/)).toBeVisible();
  await pressAndWaitForWindow(context, () =>
    page.getByRole('button', { name: 'Sign in to Meta again' }).click(),
  );
  await expect(page.getByText('Meta signed you out')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('row', { name: /Freight buyers.*Meta.*Sending people/ }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});
