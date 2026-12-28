import { clerk, setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { findOverflow } from './find-overflow.ts';
import { findWcagViolations } from './wcag-violations.ts';

const user = 'swiftwing+clerk_test@example.com';

async function readHeight(page: Page, name: string) {
  const box = await page.getByRole('button', { name, exact: true }).boundingBox();
  return box?.height;
}

test('the sign-in form follows the design', async ({ page, isMobile }) => {
  await page.goto('/sign-in');
  const main = page.getByRole('main');

  await expect(main.getByRole('textbox', { name: 'Work email' })).toBeVisible();
  await expect(main.getByRole('heading', { level: 1, name: 'Sign in' })).toHaveCSS(
    'font-size',
    '28px',
  );
  await expect(main.getByRole('link', { name: 'Create an account' })).toBeVisible();
  const signIn = main.getByRole('button', { name: 'Sign in', exact: true });
  await expect(signIn).toHaveCSS('background-color', 'rgb(255, 184, 107)');
  expect(await readHeight(page, 'Sign in')).toBe(isMobile ? 48 : 40);
  expect(await readHeight(page, 'Continue with Google')).toBe(isMobile ? 48 : 40);
  expect(await findOverflow(page)).toBeLessThanOrEqual(0);
});

test('the sign-up form says what it creates and claims no missing terms', async ({ page }) => {
  await page.goto('/sign-up');
  const main = page.getByRole('main');

  await expect(main.getByRole('button', { name: 'Create account' })).toBeVisible();
  await expect(main.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await expect(main.getByText('Have an account?')).toBeVisible();
  await expect(page.getByText('By creating an account')).toHaveCount(0);
  expect(await findOverflow(page)).toBeLessThanOrEqual(0);
});

test('the forms fit a window of 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/sign-in', '/sign-up']) {
    await page.goto(path);
    await expect(page.getByRole('textbox', { name: 'Work email' })).toBeVisible();
    expect(await findOverflow(page)).toBeLessThanOrEqual(0);
  }
});

test('offers to reload when Clerk does not load', async ({ page }) => {
  await page.clock.install();
  await page.route(/clerk/, (route) => route.abort());
  await page.goto('/sign-in');
  await expect(page.getByRole('status', { name: 'Loading the form' })).toBeVisible();
  await expect(async () => {
    await page.clock.runFor(11_000);
    await expect(page.getByText('We could not load the form')).toBeVisible({ timeout: 500 });
  }).toPass();

  expect(await findWcagViolations(page)).toEqual([]);
  await page.unroute(/clerk/);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('textbox', { name: 'Work email' })).toBeVisible();
});

for (const { address, destination } of [
  { address: '/sign-in', destination: '/lists' },
  { address: '/sign-in?redirect_url=/more', destination: '/more' },
]) {
  test(`${address} signs in with an emailed code and ends on ${destination}`, async ({ page }) => {
    await setupClerkTestingToken({ page });
    await page.goto(address);
    await page.getByRole('textbox', { name: 'Work email' }).fill(user);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('link', { name: 'Use another method' }).click();
    await page.getByRole('button', { name: /Email code/ }).click();
    const digit = page.getByRole('main').locator('.cl-otpCodeFieldInput').first();
    await expect(digit).toBeVisible();
    await expect(digit).toHaveCSS('width', '40px');
    await expect(digit).toHaveCSS('height', '48px');
    expect(await findWcagViolations(page)).toEqual([]);

    await page.getByRole('main').getByRole('textbox').first().pressSequentially('424242');
    await expect(page).toHaveURL(destination);
  });
}

test('a signed-in user stays signed in until signing out', async ({ page, isMobile }) => {
  await page.goto('/');
  await clerk.signIn({ page, emailAddress: user });
  await page.goto('/more');
  await page.reload();
  await expect(page).toHaveURL('/more');

  const account = isMobile
    ? page.getByRole('main').getByRole('button', { name: /signing out/ })
    : page.getByRole('navigation').getByRole('button');
  const menu = page.getByRole('menu');
  await expect(async () => {
    await account.click();
    await expect(menu).toBeVisible({ timeout: 1000 });
  }).toPass();
  expect(await findWcagViolations(page)).toEqual([]);

  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Sign in' }),
  ).toBeVisible();
  await page.goto('/more');
  await expect(page).toHaveURL(
    (url) => url.pathname === '/sign-in' && url.searchParams.get('redirect_url') === '/more',
  );
});
