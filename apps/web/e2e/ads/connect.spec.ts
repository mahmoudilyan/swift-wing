import { clerk } from '@clerk/testing/playwright';
import type { Locator, Page } from '@playwright/test';
import { findOverflow } from '../find-overflow.ts';
import { signedInState } from '../signed-in-state.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { setSignIn } from './ads-api.ts';
import type { PlatformName } from './ads-api.ts';
import { expect, phone, test, wide } from './open-ads.ts';

const accounts = '/settings/integrations';
const wholePage = 4200;
const smallPhone = { width: 320, height: 640 };
const lowPhone = { width: 320, height: 480 };
const longName = 'KestrelRoboticsEuropeMiddleEastAndAfricaRetargetingAccountNumberSeventeen_2026';

function findPlatform(page: Page, button: string) {
  return page.getByRole('main').getByRole('button', { name: button });
}

function findConnected(page: Page, name: string) {
  return page.getByRole('main').getByRole('link', { name, exact: true });
}

function findDisconnect(page: Page) {
  return page.getByRole('complementary').getByRole('button', { name: 'Disconnect' });
}

async function pressOnceClerkLoaded(button: Locator) {
  await clerk.loaded({ page: button.page() });
  await button.click();
}

async function pressAndWaitForWindow(button: Locator) {
  const opened = button.page().context().waitForEvent('page');
  await pressOnceClerkLoaded(button);
  const popup = await opened;
  if (!popup.isClosed()) {
    await popup.waitForEvent('close');
  }
}

function findSidewaysScroll(dialog: Locator) {
  return dialog.evaluate((element) =>
    Math.max(
      ...Array.from(element.querySelectorAll('*'))
        .filter((part) => getComputedStyle(part).overflowY === 'auto')
        .map((part) => part.scrollWidth - part.clientWidth),
    ),
  );
}

async function findGap(upper: Locator, lower: Locator) {
  const [first, second] = await Promise.all([upper.boundingBox(), lower.boundingBox()]);
  return first === null || second === null ? NaN : second.y - first.y - first.height;
}

function nameAccount(id: string, name: string) {
  return { id, name, currency: 'USD', state: 'open' as const };
}

function nameShops(count: number) {
  return Array.from({ length: count }, (_, index) =>
    nameAccount(`50000000${index}`, `Shop ${index}`),
  );
}

function seesFocus(page: Page) {
  return page.evaluate(() => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body) {
      return false;
    }
    const { bottom, left, right, top } = focused.getBoundingClientRect();
    return [top + 2, bottom - 2].every((height) =>
      focused.contains(document.elementFromPoint((left + right) / 2, height)),
    );
  });
}

function findHiddenPart(radio: Locator) {
  return radio.evaluate((element) => {
    const frame = element.closest('[role="radiogroup"]')?.parentElement;
    return element.getBoundingClientRect().bottom - (frame?.getBoundingClientRect().bottom ?? NaN);
  });
}

test('an ad platform is connected in its own window, then its account is chosen', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ accounts: [] });
  await page.goto('/ads');

  await pressAndWaitForWindow(findPlatform(page, 'Connect LinkedIn'));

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
  test(`${name} connects from the settings`, async ({ page, openScenario }) => {
    await page.setViewportSize(wide);
    await openScenario({ accounts: [], hasLists: false });
    await page.goto(accounts);
    await pressAndWaitForWindow(findPlatform(page, `Connect ${name}`));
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
  await pressOnceClerkLoaded(findPlatform(page, 'Connect Slack'));
  await expect(findConnected(page, 'Slack')).toBeVisible();

  await page.setViewportSize(wide);
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.goto(accounts);
  await pressOnceClerkLoaded(findPlatform(page, 'Connect HubSpot'));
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
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ accounts: [] });
  await page.goto('/ads');
  const connect = findPlatform(page, 'Connect LinkedIn');

  await setSignIn({ platform: 'linkedin', outcome: 'cancelled' });
  await pressAndWaitForWindow(connect);
  await expect(connect).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await setSignIn({ platform: 'linkedin', withheldScopes: ['rw_dmp_segments'] });
  await pressAndWaitForWindow(connect);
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
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ accounts: [], hasLists: false });
  await setSignIn({ platform: 'linkedin', linkedinAccounts: [] });
  await page.goto('/ads');
  await pressAndWaitForWindow(findPlatform(page, 'Connect LinkedIn'));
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
  await pressAndWaitForWindow(dialog.getByRole('button', { name: 'Use another person' }));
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

test('another ad account warns that nobody can be taken out of the old audiences any more', async ({
  page,
  openScenario,
}) => {
  test.slow();
  await page.setViewportSize(wide);
  await openScenario({
    hasAudiences: true,
    changes: ['linkedin_disconnected', 'linkedin_people_to_take_out'],
  });
  await page.goto('/ads');
  await pressAndWaitForWindow(findPlatform(page, 'Connect LinkedIn').first());
  const dialog = page.getByRole('dialog', { name: 'Choose a LinkedIn ad account' });
  const news = dialog.getByRole('status');
  await expect(dialog.getByRole('radio', { name: 'Kestrel Robotics EMEA' })).toBeChecked();
  await expect(news).toBeEmpty();

  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('radio', { name: /North America/ })).toBeChecked();
  for (const size of [wide, phone, smallPhone]) {
    await page.setViewportSize(size);
    await expect(news).toHaveText(
      "3 audiences will be made again in this account. The old ones stay in Kestrel Robotics EMEA, and Swiftwing can't take anybody out of them any more. Delete them in LinkedIn Campaign Manager. 3 people in them may no longer be there, so do this soon.",
    );
    await expect(news).toBeInViewport({ ratio: 1 });
    expect(await findOverflow(page), `${size.width} px`).toBe(0);
    await page.setViewportSize({ ...size, height: wholePage });
    expect(await findWcagViolations(page), `${size.width} px`).toEqual([]);
  }

  await dialog.getByRole('button', { name: 'Connect account' }).press('Enter');
  await expect(dialog).toBeHidden();
  await page.setViewportSize(wide);
  await page.goto(accounts);
  await expect(page.getByText('Kestrel Robotics North America. 3 audiences')).toBeVisible();
});

test('the warning and the chosen account stay in sight in a long list', async ({
  page,
  openScenario,
}) => {
  test.slow();
  await page.setViewportSize(wide);
  await openScenario({
    hasAudiences: true,
    changes: ['linkedin_disconnected', 'linkedin_people_to_take_out'],
  });
  const old = nameAccount('508211946', longName);
  await setSignIn({ platform: 'linkedin', linkedinAccounts: [...nameShops(8), old] });
  await page.goto('/ads');
  await pressAndWaitForWindow(findPlatform(page, 'Connect LinkedIn').first());
  const dialog = page.getByRole('dialog', { name: 'Choose a LinkedIn ad account' });
  const news = dialog.getByRole('status');
  const earlier = dialog.getByRole('radio', { name: longName });
  await expect(earlier).toBeChecked();

  for (const size of [wide, phone, smallPhone]) {
    const width = `${size.width} px`;
    await page.setViewportSize(size);
    await earlier.check();
    await earlier.focus();
    await expect(earlier).toBeInViewport({ ratio: 1 });
    await expect(news).toBeEmpty();
    expect(await findSidewaysScroll(dialog), width).toBe(0);

    for (const name of ['Shop 7', 'Shop 6', 'Shop 5']) {
      await page.keyboard.press('ArrowUp');
      const chosen = dialog.getByRole('radio', { name });
      await expect(chosen).toBeChecked();
      await expect(chosen).toBeInViewport({ ratio: 1 });
      await expect(news).toBeInViewport({ ratio: 1 });
      expect(await findGap(chosen, news), `${name}, ${width}`).toBeGreaterThanOrEqual(0);
    }
    await dialog.getByRole('radio', { name: 'Shop 0' }).check();
    await expect(news).toBeInViewport({ ratio: 1 });
    await expect(
      dialog.getByRole('button', { name: 'Connect account' }),
    ).toHaveAccessibleDescription(/^3 audiences will be made again in this account\./);
    expect(await findSidewaysScroll(dialog), width).toBe(0);
    await page.setViewportSize({ ...size, height: wholePage });
    expect(await findWcagViolations(page), width).toEqual([]);
  }
});

for (const { lowest, name, size } of [
  { name: 'the account of before', size: phone, lowest: '508211946' },
  { name: 'the account of before', size: smallPhone, lowest: '508211946' },
  { name: 'the account of before', size: lowPhone, lowest: '508211946' },
  { name: 'the warning', size: smallPhone, lowest: '500000009' },
  { name: 'the warning', size: lowPhone, lowest: '500000009' },
]) {
  test(`a long list opens at its search with ${name} at ${size.width} x ${size.height}`, async ({
    page,
    openScenario,
  }) => {
    await page.setViewportSize(size);
    await openScenario({ hasAudiences: true, changes: ['linkedin_disconnected'] });
    const linkedinAccounts = [...nameShops(8), nameAccount(lowest, 'Kestrel Robotics')];
    await setSignIn({ platform: 'linkedin', linkedinAccounts });
    await page.goto('/ads');
    await pressOnceClerkLoaded(findPlatform(page, 'Connect LinkedIn').first());
    const dialog = page.getByRole('dialog', { name: 'Choose a LinkedIn ad account' });
    await expect(dialog.getByRole('searchbox', { name: 'Search accounts' })).toBeFocused();
    expect(await seesFocus(page)).toBe(true);

    const chosen = dialog.getByRole('radio', { checked: true });
    await expect(chosen).toHaveValue(lowest === '508211946' ? lowest : '500000000');
    expect(await findHiddenPart(chosen)).toBeLessThanOrEqual(0);
  });
}

test('the focus is never under the warning on a low phone', async ({ page, openScenario }) => {
  test.slow();
  await page.setViewportSize(wide);
  await openScenario({
    hasAudiences: true,
    changes: ['meta_disconnected', 'people_to_take_out'],
  });
  const closed = { ...nameAccount('1', 'Kestrel Terms'), state: 'terms_not_accepted' as const };
  const old = nameAccount('20411873', longName);
  await setSignIn({ platform: 'meta', metaAccounts: [closed, ...nameShops(4), old] });
  await page.goto('/ads');
  await pressAndWaitForWindow(findPlatform(page, 'Connect Meta').first());
  const dialog = page.getByRole('dialog', { name: 'Choose a Meta ad account' });
  await expect(dialog.getByRole('radio', { name: longName })).toBeChecked();

  for (const height of [844, 664, 640, 568, 480, 360]) {
    for (const width of [390, 320]) {
      const size = `${width} x ${height}`;
      await page.setViewportSize({ width, height });
      await dialog.getByRole('radio', { name: longName }).check();
      await dialog.getByRole('radio', { name: longName }).focus();
      await expect.poll(() => seesFocus(page), size).toBe(true);
      for (const key of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'Tab']) {
        await page.keyboard.press(key);
        await expect.poll(() => seesFocus(page), `${key}, ${size}`).toBe(true);
      }
      await expect(dialog.getByRole('link', { name: /Custom Audience terms/ })).toBeFocused();
      await expect(dialog.getByRole('status')).not.toBeEmpty();
    }
  }
});

test('signing in again removes the notice and starts the audiences', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  await openScenario({ hasAudiences: true, changes: ['meta_signed_out'] });
  await page.goto('/ads');
  await expect(page.getByText('Meta signed you out')).toHaveCount(1);
  await expect(page.getByText(/^2 audiences stopped updating on/)).toBeVisible();
  await pressAndWaitForWindow(page.getByRole('button', { name: 'Sign in to Meta again' }));
  await expect(page.getByText('Meta signed you out')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('row', { name: /Freight buyers.*Meta.*Sending people/ }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});
