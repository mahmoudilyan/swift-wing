import type { Page } from '@playwright/test';
import { findOverflow } from '../find-overflow.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { expect, phone, test, wide } from './open-billing.ts';

const pages = [
  { address: '/settings', heading: 'Delete workspace' },
  { address: '/settings/delete', heading: 'Delete Kestrel Robotics?' },
  { address: '/settings/plan', heading: 'Invoices' },
  { address: '/settings/plan/buy', heading: 'Buy credits' },
  { address: '/settings/plan/change/scale', heading: 'Change to Scale' },
  { address: '/settings/plan/change/starter', heading: 'Change to Starter' },
  { address: '/more', heading: '4,347 credits left' },
];

const phoneAsTallAsThePages = { ...phone, height: 1800 };

async function openPages(page: Page, visit: () => Promise<void>) {
  for (const { address, heading } of pages) {
    await page.goto(address);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await visit();
  }
}

test('no page breaks WCAG 2.2 AA or is wider than the screen', async ({ page, openScenario }) => {
  test.slow();
  await openScenario({ name: 'growth' });
  for (const size of [wide, phoneAsTallAsThePages]) {
    await page.setViewportSize(size);
    await openPages(page, async () => {
      expect(await findWcagViolations(page)).toEqual([]);
      expect(await findOverflow(page)).toBe(0);
    });
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await openPages(page, async () => {
    expect(await findOverflow(page)).toBe(0);
  });
});

test('the plan page is drawn like the design', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth' });
  await page.setViewportSize(wide);
  await page.goto('/settings/plan');

  await expect(page.getByText('4,347 left', { exact: true })).toHaveCSS('font-size', '24px');
  await expect(page.getByText('5,653 of 10,000 used')).toBeVisible();
  await expect(page.getByText('10,000 more arrive on 1 January.')).toBeVisible();
  const bar = page.locator('[data-credit-bar]');
  expect(await bar.boundingBox()).toMatchObject({ x: 544, width: 880, height: 12 });
  const widths = await bar
    .locator('span')
    .evaluateAll((parts) => parts.map((part) => Math.round(part.getBoundingClientRect().width)));
  expect(widths).toEqual([277, 141, 67, 12]);
  const plans = page.getByRole('region', { name: 'Plans' });
  await expect(plans.getByRole('row')).toHaveText([
    /^Plan/,
    'Starter2,500$49$24Change to Starter',
    'Growth10,000$149$18Your plan',
    'Scale40,000$399$12Change to Scale',
  ]);
  const heights = await plans
    .getByRole('row')
    .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
  expect(heights).toEqual([36, 48, 48, 48]);
  await expect(page.getByRole('row', { name: /Download/ })).toHaveText([
    '1 Dec 2026Growth, December$149.00Download',
    '18 Nov 20261,000 more credits$18.00Download',
    '1 Nov 2026Growth, November$149.00Download',
    '1 Oct 2026Starter, October$49.00Download',
  ]);

  await page.setViewportSize(phone);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Plan and invoices/);
  await expect(plans).toBeHidden();
  const change = page.getByRole('main').getByRole('link', { name: 'Change to Scale' });
  expect((await change.boundingBox())?.height).toBe(48);
  const download = page.getByRole('link', { name: 'Download the invoice of 1 Dec 2026' });
  expect((await download.boundingBox())?.height).toBe(44);
  await page.getByRole('link', { name: 'More' }).first().click();
  await expect(page).toHaveURL('/more');
});

test('moves the focus with the tabs, not with a dialog', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth' });
  await page.goto('/settings');
  const tabs = page.getByRole('navigation', { name: 'Settings' });
  await expect(tabs.locator('[aria-current="page"]')).toHaveText('Workspace');
  await tabs.getByRole('link', { name: 'Plan and credits' }).press('Enter');

  await expect(page).toHaveURL('/settings/plan');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(tabs.locator('[aria-current="page"]')).toHaveText('Plan and credits');
  const change = page.getByRole('link', { name: 'Change to Scale' });
  await change.press('Enter');
  await expect(page.getByRole('button', { name: 'Pay $96.77' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(change).toBeFocused();
});
