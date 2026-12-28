import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

const phone = { width: 390, height: 844 };
const phoneWithNothingBehindTabs = { width: 390, height: 2400 };

test.use({ storageState: signedInState });

function findNotice(page: Page) {
  return page.getByRole('main').getByRole('region', { name: 'Sample data' });
}

async function measure(page: Page) {
  const notice = await findNotice(page).boundingBox();
  const title = await page.getByRole('heading', { level: 1 }).boundingBox();
  if (notice === null || title === null) {
    throw new Error('The page has no notice or no title');
  }
  return { notice, title };
}

for (const path of ['/lists', '/lists/new', '/more']) {
  test(`${path} says that found data is made up`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await expect(findNotice(page)).toHaveText(
      'Sample dataPeople, emails and phone numbers found on this server are made up.',
    );
    await expect(findNotice(page).getByRole('button')).toHaveCount(0);
    const wide = await measure(page);
    expect(wide.notice).toMatchObject({ y: 0, height: 52 });
    expect(wide.title.y).toBeGreaterThanOrEqual(52);
    expect(await findWcagViolations(page)).toEqual([]);

    await page.setViewportSize(phone);
    const narrow = await measure(page);
    expect(narrow.notice.y).toBeCloseTo(56, 1);
    expect(narrow.title.y).toBeLessThan(56);
    await page.setViewportSize(phoneWithNothingBehindTabs);
    expect(await findWcagViolations(page)).toEqual([]);

    await page.setViewportSize({ width: 320, height: 640 });
    expect(
      await findNotice(page).evaluate((notice) => ({
        isCut: notice.scrollWidth > notice.clientWidth,
        isOutside: notice.getBoundingClientRect().right > window.innerWidth,
      })),
    ).toEqual({ isCut: false, isOutside: false });
  });
}

test('the label adds no scrolling to a page that fits the window', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.goto('/more');
  await expect(findNotice(page)).toBeVisible();

  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
  ).toBeLessThanOrEqual(0);
});

test('a page that fails keeps the label', async ({ page }) => {
  await page.goto('/lists/0193b4c0-0000-7000-8000-000000000000');

  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(findNotice(page)).toBeVisible();
});
