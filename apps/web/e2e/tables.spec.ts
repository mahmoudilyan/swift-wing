import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { FileChooser, Page } from '@playwright/test';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

const leads = [
  'Name,Company,Notes,',
  ...Array.from({ length: 12 }, (_, index) => `Lead ${index + 1},Alder & Rowe,Private,`),
  '',
  'Too short',
  'One,too,many,values,here',
].join('\r\n');

type ChosenFile = Parameters<FileChooser['setFiles']>[0];

async function pick(page: Page, file: ChosenFile) {
  const button = page.getByRole('button', { name: 'CSV file' });
  await expect(async () => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 1000 }),
      button.click({ timeout: 1000 }),
    ]);
    await chooser.setFiles(file);
  }).toPass();
}

function pickFile(page: Page, content: string | Buffer, name: string) {
  return pick(page, { name, mimeType: 'text/csv', buffer: Buffer.from(content) });
}

async function chooseFile(page: Page, content: string | Buffer, name = 'spring-leads.csv') {
  await page.goto('/tables/new');
  await pickFile(page, content, name);
}

test.describe('signed in', () => {
  test.use({ storageState: signedInState });

  test('creates an empty table and lists it', async ({ page }, { testId }) => {
    const name = `Prospects ${testId}`;
    await page.goto('/tables');
    await page.getByRole('main').getByRole('link', { name: 'New table' }).click();
    await page.getByRole('textbox', { name: 'Table name' }).fill(name);
    await page.getByRole('button', { name: 'Create empty table' }).click();

    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page).toHaveTitle(`${name} | Swiftwing`);
    await expect(page.getByText('This table is empty.')).toBeVisible();
    expect(await findWcagViolations(page)).toEqual([]);

    await page.goto('/tables');
    await expect(page.getByRole('row', { name })).toContainText('0 rows');
    expect(await findWcagViolations(page)).toEqual([]);
  });

  test('previews, cleans and imports a CSV', async ({ page }, { testId }) => {
    const name = `Leads ${testId}`;
    await chooseFile(page, leads);

    await expect(page.getByRole('heading', { name: 'Check your columns' })).toBeFocused();
    await expect(page.getByText('12 rows can be imported. 2 rows will be rejected')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Table name' })).toHaveValue('spring-leads');
    await expect(page.getByRole('rowheader')).toHaveText(
      Array.from({ length: 10 }, (_, index) => String(index + 2)),
    );
    await expect(page.getByText('Enter a name or exclude this column.')).toBeVisible();
    expect(await findWcagViolations(page)).toEqual([]);

    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByRole('textbox', { name: 'Name of column 4' })).toBeFocused();

    await page.getByRole('checkbox', { name: 'Import column 4' }).uncheck();
    await page.getByRole('checkbox', { name: 'Import column 3' }).uncheck();
    await page.getByRole('textbox', { name: 'Name of column 2' }).fill('Employer');
    await page.getByRole('textbox', { name: 'Table name' }).fill(name);
    expect(await findWcagViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Import' }).click();

    await expect(page.getByRole('heading', { name: 'Import finished' })).toBeFocused();
    await expect(page.getByRole('main').getByRole('listitem')).toHaveText([
      '12 rows imported',
      '2 rows rejected',
    ]);
    await expect(page.getByRole('row')).toHaveText([
      'RowReason',
      '15It has 1 value, but the header has 4.',
      '16It has 5 values, but the header has 4.',
    ]);
    expect(await findWcagViolations(page)).toEqual([]);

    await page.getByRole('link', { name: 'Open table' }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.getByRole('columnheader')).toHaveText(['Row', 'Name', 'Employer']);
    await expect(page.getByRole('row').nth(1)).toHaveText('1Lead 1Alder & Rowe');
    await expect(page.getByText('12 rows, 2 columns')).toBeVisible();
    expect(await findWcagViolations(page)).toEqual([]);
  });

  test('shows which previewed rows will be rejected', async ({ page }) => {
    await chooseFile(page, 'a,b\n1\n1,2\n');

    await expect(page.getByRole('row').nth(1)).toContainText(
      'Will be rejected. It has 1 value, but the header has 2.',
    );
    await expect(page.getByRole('row').nth(2)).toContainText('Ready');
    expect(await findWcagViolations(page)).toEqual([]);
  });

  test('needs at least one column and different names', async ({ page }) => {
    await chooseFile(page, 'Email,email\na,b\n');

    await expect(page.getByText('Another column has this name.')).toHaveCount(2);
    await page.getByRole('checkbox', { name: 'Import column 2' }).uncheck();
    await expect(page.getByText('Another column has this name.')).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Import column 1' }).uncheck();
    await expect(page.getByRole('alert')).toHaveText('Include at least one column.');
    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByRole('heading', { name: 'Check your columns' })).toBeVisible();
  });

  for (const { problem, content, reason } of [
    { problem: 'empty', content: '', reason: 'The file is empty.' },
    {
      problem: 'without data rows',
      content: 'Name,Company\n\n',
      reason: 'The file has a header but no rows below it.',
    },
    {
      problem: 'unreadable',
      content: Buffer.from('Name\nJosé', 'latin1'),
      reason: 'The file is not saved as UTF-8 text.',
    },
    {
      problem: 'larger than 25 MB',
      content: Buffer.alloc(25 * 1024 * 1024 + 1, 'a'),
      reason: 'The file is larger than 25 MB.',
    },
  ]) {
    test(`explains why a file that is ${problem} cannot be imported`, async ({ page }, {
      testId,
    }) => {
      const name = `refused-${testId}`;
      await chooseFile(page, content, `${name}.csv`);

      await expect(page.getByRole('alert')).toContainText(reason);
      await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
      expect(await findWcagViolations(page)).toEqual([]);

      await page.goto('/tables');
      await expect(page.getByRole('heading', { level: 1, name: 'Tables' })).toBeVisible();
      await expect(page.getByText(name)).toHaveCount(0);
    });
  }

  test('lets the user choose another file after a refused one', async ({ page }) => {
    await chooseFile(page, '');
    await expect(page.getByRole('alert')).toBeVisible();
    await pickFile(page, 'a\n1\n', 'good.csv');

    await expect(page.getByRole('heading', { name: 'Check your columns' })).toBeVisible();
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'New table' })).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('checks a corrected file that was saved under the same name', async ({ page }, testInfo) => {
    const path = testInfo.outputPath('leads.csv');
    await writeFile(path, '');
    await page.goto('/tables/new');
    await pick(page, path);
    await expect(page.getByRole('alert')).toContainText('The file is empty.');

    await writeFile(path, 'a\n1\n');
    await pick(page, path);
    await expect(page.getByRole('heading', { name: 'Check your columns' })).toBeVisible();
  });

  test('never shows the columns of the previous file', async ({ page }) => {
    await chooseFile(page, 'Old column\n1\n', 'old.csv');
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await page.evaluate(() => {
      document.body.dataset['previews'] = '0';
      new MutationObserver(() => {
        if (document.body.textContent.includes('Check your columns')) {
          document.body.dataset['previews'] = '1';
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await pickFile(page, '', 'new.csv');

    await expect(page.getByRole('alert')).toContainText('The file is empty.');
    await expect(page.locator('body')).toHaveAttribute('data-previews', '0');
  });

  test('announces that a file is being checked', async ({ page }) => {
    await page.route(/step=preview/, async (route) => {
      await expect(page.getByRole('status')).toHaveText('Checking the file');
      await route.continue();
    });
    await chooseFile(page, 'a\n1\n');

    await expect(page.getByRole('heading', { name: 'Check your columns' })).toBeVisible();
  });

  test('keeps the edited columns when the connection drops', async ({ page, context }) => {
    await chooseFile(page, 'a\n1\n');
    const column = page.getByRole('textbox', { name: 'Name of column 1' });
    await column.fill('Renamed');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Import' }).click();

    await expect(page.getByRole('alert')).toContainText('the table may already exist');
    await expect(column).toHaveValue('Renamed');

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible();
  });

  test('fits a long table name on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await chooseFile(page, 'a\n1\n', `${'long_name_'.repeat(6)}.csv`);
    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible();
    const findOverflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

    expect(await findOverflow()).toBeLessThanOrEqual(0);
    await page.getByRole('link', { name: 'Open table' }).click();
    await expect(page.getByText('1 row, 1 column')).toBeVisible();
    expect(await findOverflow()).toBeLessThanOrEqual(0);
    await page.goto('/tables');
    expect(await findOverflow()).toBeLessThanOrEqual(0);
  });

  test('returns to the same page after signing in again', async ({ page, context }) => {
    await page.goto('/tables');
    await expect(page.getByRole('heading', { level: 1, name: 'Tables' })).toBeVisible();
    await context.clearCookies();
    await page.getByRole('main').getByRole('link', { name: 'New table' }).click();

    await expect(page).toHaveURL(
      (url) =>
        url.pathname === '/sign-in' && url.searchParams.get('redirect_url') === '/tables/new',
    );
  });

  test('pages through a long table and its rejected rows', async ({ page }) => {
    const rows = Array.from({ length: 101 }, (_, index) => `Lead ${index + 1},x\nshort`);
    await chooseFile(page, `Name,Company\n${rows.join('\n')}\n`);
    await page.getByRole('button', { name: 'Import' }).click();

    await expect(page.getByText('Page 1 of 2')).toBeVisible();
    await page.getByRole('link', { name: 'Next page' }).click();
    await expect(page.getByText('Page 2 of 2')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Import finished' })).toBeFocused();
    await expect(page.getByRole('row')).toHaveText([
      'RowReason',
      '203It has 1 value, but the header has 2.',
    ]);
    expect(await findWcagViolations(page)).toEqual([]);

    await page.getByRole('link', { name: 'Open table' }).click();
    await page.getByRole('link', { name: 'Next page' }).click();
    await expect(page.getByRole('row').nth(1)).toHaveText('101Lead 101x');
    await page.getByRole('link', { name: 'Previous page' }).click();
    await expect(page.getByRole('row').nth(1)).toHaveText('1Lead 1x');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(page.getByRole('row').nth(1)).toBeInViewport();
    expect(await findWcagViolations(page)).toEqual([]);
  });

  test('answers a missing table with a 404 page', async ({ page }) => {
    const response = await page.goto('/tables/0193b4c0-0000-7000-8000-000000000000');

    expect(response?.status()).toBe(404);
    await expect(page).toHaveTitle('Page not found | Swiftwing');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to the home page' }).click();
    await expect(page).toHaveURL('/');
  });
});

for (const path of ['/tables', '/tables/new', '/tables/0193b4c0-0000-7000-8000-000000000000']) {
  test(`${path} asks signed-out visitors to sign in`, async ({ page }) => {
    await page.goto(path);

    await expect(page).toHaveURL((url) => url.pathname === '/sign-in');
  });
}
