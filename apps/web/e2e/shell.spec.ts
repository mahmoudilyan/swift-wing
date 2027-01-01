import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { findOverflow } from './find-overflow.ts';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

const missingList = '/lists/0193b4c0-0000-7000-8000-000000000000';

test.use({ storageState: signedInState });

function mainNavigation(page: Page) {
  return page.getByRole('navigation', { name: 'Main' });
}

async function openMore(page: Page) {
  await page.goto('/more');
  await expect(page.getByRole('heading', { name: /^[\d,.]+ credits left$/u })).toBeVisible();
}

async function openAccountMenu(page: Page, isMobile: boolean) {
  const account = isMobile
    ? page.getByRole('main').getByRole('button', { name: /signing out/ })
    : mainNavigation(page).getByRole('button');
  await expect(async () => {
    await account.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible({ timeout: 1000 });
  }).toPass();
  return account;
}

test('ignores a dark system and a saved dark choice', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    localStorage.setItem('mantine-color-scheme-value', 'dark');
  });
  await openMore(page);

  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('serves the fonts itself and draws with them', async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', (request) => {
    if (request.resourceType() === 'font') {
      origins.add(new URL(request.url()).origin);
    }
  });
  await page.goto('/sign-up');
  const brand = page.getByText('Swiftwing', { exact: true });

  await expect(page.locator('body')).toHaveCSS('font-family', /^"?Special Gothic"?,/);
  await expect(brand).toHaveCSS('font-family', /^"?Special Gothic Expanded One"?,/);
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.fonts)
          .filter(({ status }) => status === 'loaded')
          .map(({ family }) => family.replaceAll('"', ''))
          .sort(),
      ),
    )
    .toEqual(['Special Gothic', 'Special Gothic Expanded One']);
  expect([...origins]).toEqual([baseURL]);
});

test('shows one navigation with one current place on every page', async ({ page, isMobile }) => {
  await openMore(page);
  await expect(mainNavigation(page)).toHaveCount(1);
  await expect(mainNavigation(page).getByRole('link')).toHaveText(
    isMobile
      ? ['Lists', 'Signals', 'Workflows', 'Ads', 'Runs', 'More']
      : ['Swiftwing', 'Lists', 'Signals', 'Workflows', 'Ads', 'Run history', 'Settings'],
  );

  await page.goto('/lists');
  const current = mainNavigation(page).locator('[aria-current="page"]');
  await expect(current).toHaveText(['Lists']);
  await page.goto('/lists/new');
  await expect(current).toHaveCount(isMobile ? 0 : 1);
});

test('switches between the two navigations at 768 px', async ({ page }) => {
  await openMore(page);
  const settings = mainNavigation(page).getByRole('link', { name: 'Settings' });
  const more = mainNavigation(page).getByRole('link', { name: 'More' });

  await page.setViewportSize({ width: 768, height: 900 });
  await expect(settings).toBeVisible();
  await expect(more).toBeHidden();
  await page.setViewportSize({ width: 767, height: 900 });
  await expect(settings).toBeHidden();
  await expect(more).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await mainNavigation(page).boundingBox())?.width).toBe(208);
  expect((await page.getByRole('main').boundingBox())?.width).toBe(1232);
});

test('moves focus to the title of a new page, and never on the first load', async ({ page }) => {
  await openMore(page);
  await expect(page.getByRole('heading', { level: 1 })).not.toBeFocused();
  await mainNavigation(page).getByRole('link', { name: 'Lists', exact: true }).click();

  await expect(page).toHaveURL('/lists');
  await expect(page.getByRole('heading', { level: 1, name: 'Lists' })).toBeFocused();
});

test('starts the page with a link to its content', async ({ page }) => {
  await openMore(page);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });

  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
});

test('opens the account menu by keyboard and gives focus back', async ({ page, isMobile }) => {
  await openMore(page);
  const account = await openAccountMenu(page, isMobile);

  await expect(page.locator('[role="menu"]:focus-within')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Manage account' })).toBeFocused();
  await expect(page.getByRole('menuitem')).toHaveText(['Manage account', 'Sign out']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(account).toBeFocused();
});

const knownClerkViolations = ['aria-required-parent'];

test('keeps the words of the account window readable', async ({ page, isMobile }) => {
  await openMore(page);
  await openAccountMenu(page, isMobile);
  await page.getByRole('menuitem', { name: 'Manage account' }).click();

  const window = page.getByRole('dialog');
  await expect(window.getByText('Primary')).toHaveCSS('color', 'rgb(72, 96, 122)');
  await expect(window.getByRole('button', { name: 'Update profile' })).toBeVisible();
  await expect(window.getByRole('button', { name: 'Add email address' })).toBeVisible();
  const violations = await findWcagViolations(page);
  expect(violations.map(({ id }) => id)).toEqual(knownClerkViolations);
});

function isInFront(element: Element) {
  const { left, bottom } = element.getBoundingClientRect();
  return document.elementFromPoint(left + 8, bottom - 8) === element;
}

test('keeps the bottom bar of a phone page, and what is focused, in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openMore(page);
  await page.getByRole('main').evaluate((main) => {
    const rows = Array.from({ length: 40 }, (_, index) => `<button>Row ${index}</button><br>`);
    const place = 'position: sticky; bottom: var(--sw-size-below-page); height: 7rem';
    const bar = `<div data-phone-action style="${place}; background: white">Bar</div>`;
    main.insertAdjacentHTML('beforeend', `${rows.join('')}${bar}`);
  });
  expect(await page.locator('[data-phone-action]').evaluate(isInFront)).toBe(true);

  await page.getByRole('button', { name: 'Row 0' }).focus();
  for (let row = 1; row < 40; row += 1) {
    await page.keyboard.press('Tab');
    const focused = page.getByRole('button', { name: `Row ${row}`, exact: true });
    await expect(focused).toBeFocused();
    expect(await focused.evaluate(isInFront)).toBe(true);
  }
});

test('keeps the navigation when a page fails', async ({ page, isMobile }) => {
  const response = await page.goto(missingList);

  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await mainNavigation(page)
    .getByRole('link', { name: isMobile ? 'More' : 'Lists', exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toHaveCount(0);
});

test('/more has no WCAG 2.2 AA violations and fits 320 px', async ({ page }) => {
  await openMore(page);
  expect(await findWcagViolations(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 640 });
  expect(await findOverflow(page)).toBeLessThanOrEqual(0);
});

test('refreshes the credits only while the page is visible', async ({ page }) => {
  await page.clock.install();
  let count = 0;
  await page.route('/workspace-summary', async (route) => {
    count += 1;
    const response = await route.fetch();
    const summary: unknown = await response.json();
    const credits = { monthly: 10_000, total: 10_000, left: 4347, used: 5653, next: 10_000 };
    await route.fulfill({
      response,
      json: Object.assign({}, summary, { credits: { ...credits, renewsOn: '2027-01-01' } }),
    });
  });
  await openMore(page);
  await expect(async () => {
    await page.clock.runFor(60_000);
    await expect(page.getByRole('heading', { name: '4,347 credits left' })).toBeVisible({
      timeout: 1000,
    });
  }).toPass();

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
  });
  const seen = count;
  await page.clock.runFor(300_000);
  expect(count).toBe(seen);
});
