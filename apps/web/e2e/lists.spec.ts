import { writeFile } from 'node:fs/promises';
import { clerk } from '@clerk/testing/playwright';
import { expect, test } from '@playwright/test';
import { findOverflow } from './find-overflow.ts';
import { chooseFile, importLeads, openImport } from './import-leads.ts';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

const wide = { width: 1440, height: 900 };
const missingList = '/lists/0193b4c0-0000-7000-8000-000000000000';

test.describe('signed in', () => {
  test.use({ storageState: signedInState });

  test('creates an empty list and shows it', async ({ page }, { testId }) => {
    const name = `Prospects ${testId}`;
    await page.setViewportSize(wide);
    await page.goto('/lists/new');
    await page.getByRole('button', { name: 'Start with an empty list' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'List name' }).fill(name);
    await dialog.getByRole('button', { name: 'Create list' }).click();

    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page).toHaveTitle(`${name} | Swiftwing`);
    await expect(page.getByRole('heading', { name: 'This list is empty' })).toBeVisible();
    expect(await findWcagViolations(page)).toEqual([]);

    await page.goto('/lists');
    await expect(page.getByRole('main').getByRole('link', { name })).toBeVisible();
    expect(await findWcagViolations(page)).toEqual([]);
  });

  test('imports a list and more leads into it, renames it and deletes it', async ({ page }, {
    testId,
  }) => {
    const name = `Leads ${testId}`;
    const leads = page.getByRole('rowheader');
    await page.setViewportSize(wide);
    await importLeads(page, { name, content: 'Name,Company\nAda,Acme\n' });
    await expect(page).toHaveTitle(`${name} | Swiftwing`);
    await expect(page.getByRole('row').nth(1)).toHaveText('1AdaAcme');
    expect(await findWcagViolations(page)).toEqual([]);

    await page.getByRole('link', { name: 'Import leads' }).click();
    const dialog = page.getByRole('dialog');
    await chooseFile(page, {
      name: 'more.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Name,Company,Partner\nBob,Birch,Yes\n'),
    });
    await dialog.getByRole('button', { name: 'Import 1 row' }).click();
    await expect(page.getByRole('dialog', { name: '1 lead imported' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(leads).toHaveText(['Ada', 'Bob']);
    await expect(page.getByRole('columnheader', { name: 'Partner' })).toBeVisible();
    await expect(page.getByText('2 leads', { exact: true }).first()).toBeVisible();

    await page.getByRole('searchbox', { name: 'Search leads' }).fill('Birch');
    await expect(leads).toHaveText(['Bob']);
    await page.getByRole('button', { name: 'List actions' }).click();
    await page.getByRole('menuitem', { name: 'Rename list' }).click();
    await dialog.getByRole('textbox').fill(`Renamed ${testId}`);
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Renamed ${testId}`);
    await expect(leads).toHaveText(['Bob']);

    await page.getByRole('button', { name: 'List actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete list' }).click();
    await dialog.getByRole('button', { name: 'Delete list' }).click();
    await expect(page).toHaveURL('/lists');
    await expect(page.getByText(`Renamed ${testId}`)).toHaveCount(0);
  });

  test('checks a corrected file that was saved under the same name', async ({ page }, testInfo) => {
    const path = testInfo.outputPath('leads.csv');
    await writeFile(path, '');
    await openImport(page);
    await chooseFile(page, path);
    await expect(page.getByRole('alert')).toContainText('The file is empty.');

    await writeFile(path, 'Name,Company\nAda,Acme\n');
    await chooseFile(page, path);
    await expect(page.getByRole('button', { name: 'Import 1 row' })).toBeVisible();
  });

  test('refuses a file that is not UTF-8 text', async ({ page }) => {
    await openImport(page);
    await chooseFile(page, {
      name: 'leads.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Name,Company\nJosé,Acme\n', 'latin1'),
    });

    await expect(page.getByRole('alert')).toContainText('The file is not saved as UTF-8 text.');
    expect(await findWcagViolations(page)).toEqual([]);
  });

  test('fits a long list name on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await importLeads(page, {
      name: 'long_name_'.repeat(6),
      content: 'Name,Company\nAda,Acme\n',
    });
    await expect(page.getByRole('main').getByRole('link', { name: 'Ada' })).toBeVisible();
    expect(await findOverflow(page)).toBeLessThanOrEqual(0);
    await page.goto('/lists');
    await expect(page.getByText('long_name_'.repeat(6)).last()).toBeVisible();
    expect(await findOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('reaches the end of a long list', async ({ page }, { testId }) => {
    const rows = Array.from({ length: 101 }, (_, index) => `Lead ${index + 1},Acme`);
    await page.setViewportSize(wide);
    await importLeads(page, {
      name: `Long ${testId}`,
      content: `Name,Company\n${rows.join('\n')}\n`,
    });

    await expect(page.getByRole('grid')).toHaveAttribute('aria-rowcount', '102');
    await page.getByRole('row').nth(1).getByRole('rowheader').click();
    await page.keyboard.press('ControlOrMeta+End');
    await expect(page.getByRole('row').last()).toHaveText('101Lead 101Acme');
    expect(await findWcagViolations(page)).toEqual([]);
  });

  test('returns to the same page after signing in again', async ({ page, context }) => {
    await page.goto('/lists/new');
    await expect(page.getByRole('heading', { level: 1, name: 'New list' })).toBeVisible();
    await clerk.loaded({ page });
    await context.clearCookies();
    await page.getByRole('link', { name: 'Lists', exact: true }).first().click();

    await expect(page).toHaveURL(
      (url) => url.pathname === '/sign-in' && url.searchParams.get('redirect_url') === '/lists',
    );
  });

  test('answers a missing list with a 404 page', async ({ page }) => {
    const response = await page.goto(missingList);

    expect(response?.status()).toBe(404);
    await expect(page).toHaveTitle('Page not found | Swiftwing');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to your lists' }).click();
    await expect(page).toHaveURL('/lists');
  });
});

for (const path of ['/lists', '/lists/import', '/lists/new', missingList]) {
  test(`${path} asks signed-out visitors to sign in`, async ({ page }) => {
    await page.goto(path);

    await expect(page).toHaveURL((url) => url.pathname === '/sign-in');
  });
}
