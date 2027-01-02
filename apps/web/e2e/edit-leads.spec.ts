import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { findOverflow } from './find-overflow.ts';
import { importLeads } from './import-leads.ts';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

test.use({ storageState: signedInState, viewport: { width: 1440, height: 900 } });

const leads = [
  'Name,Company,Share,Partner',
  'Ada Moss,Kestrel,50%,North',
  'Ben Hart,Alder & Rowe,500,North',
  'Cleo Ruiz,Juniper,+1 404 555 0163,',
  'Dan Webb,Osprey,5%,South',
].join('\n');

const listNames = (page: Page) => page.getByRole('rowheader');
const cellOf = (page: Page, row: number, column: number) =>
  page.getByRole('row').nth(row).locator('td, th').nth(column);

test('an edit stays after a reload, and an emptied cell stays empty', async ({ page }, {
  testId,
}) => {
  await importLeads(page, { content: leads, name: `Edits ${testId}` });
  await cellOf(page, 1, 2).dblclick();
  await page.keyboard.type(' Robotics');
  await page.keyboard.press('Tab');
  await expect(cellOf(page, 1, 3)).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(cellOf(page, 1, 3)).toHaveText('');
  await expect(async () => {
    await page.reload();
    await expect(cellOf(page, 1, 2)).toHaveText('Kestrel Robotics', { timeout: 1000 });
    await expect(cellOf(page, 1, 3)).toHaveText('', { timeout: 1000 });
  }).toPass();
});

test('searches, filters and sorts, and keeps the view in the address', async ({ page }, {
  testId,
}) => {
  await importLeads(page, { content: leads, name: `Views ${testId}` });
  const search = page.getByRole('searchbox', { name: 'Search leads' });
  await search.fill('50%');
  await expect(listNames(page)).toHaveText(['Ada Moss']);
  await expect(page.getByText('1 of 4 leads').first()).toBeVisible();
  await search.fill('');
  await expect(listNames(page)).toHaveCount(4);

  await page.getByRole('columnheader', { name: 'Name' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Sort Z to A' }).click();
  await expect(listNames(page)).toHaveText(['Dan Webb', 'Cleo Ruiz', 'Ben Hart', 'Ada Moss']);
  await expect(cellOf(page, 1, 0)).toContainText('4');
  await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );

  await page.getByRole('button', { name: 'Filter' }).click();
  const filter = page.getByRole('dialog');
  await filter.getByRole('combobox', { name: 'Column' }).click();
  await page.getByRole('option', { name: 'Partner' }).click();
  await filter.getByRole('combobox', { name: 'Comparison' }).click();
  await page.getByRole('option', { name: 'is not empty' }).click();
  await expect(listNames(page)).toHaveText(['Dan Webb', 'Ben Hart', 'Ada Moss']);
  expect(await findWcagViolations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(filter).toHaveCount(0);

  await page.reload();
  await expect(listNames(page)).toHaveText(['Dan Webb', 'Ben Hart', 'Ada Moss']);
  await page.getByRole('button', { name: '1 filter' }).click();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(listNames(page)).toHaveCount(4);
});

test('exports, keeps a lead from being contacted, and deletes', async ({ context, page }, {
  testId,
}) => {
  const name = `Changes ${testId}`;
  await importLeads(page, { content: leads, name });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('button', { name: 'List actions' })
      .click()
      .then(() => page.getByRole('menuitem', { name: 'Export as CSV' }).click()),
  ]);
  const file = await readFile(await download.path(), 'utf8');
  expect(file).toContain('Ada Moss');
  expect(file).toContain('+1 404 555 0163');

  await cellOf(page, 1, 1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: "Don't contact" }).click();
  const question = page.getByRole('dialog');
  expect(await findWcagViolations(page)).toEqual([]);
  await question.getByRole('button', { name: "Don't contact" }).click();
  await expect(question).toHaveCount(0);
  await expect(page.getByText('Ada Moss will not be contacted')).toBeVisible();
  await expect(page.getByRole('main')).toContainText(
    'We take them out of your audiences within a day. You also have to ask each ad platform to delete their details.',
  );
  for (const size of [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await expect(page.getByRole('button', { name: 'Copy the text' })).toBeVisible();
    expect(await findOverflow(page), `${size.width} px`).toBe(0);
    expect(await findWcagViolations(page), `${size.width} px`).toEqual([]);
  }
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy the text' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^On \d{1,2} \w+ \d{4} we removed people from the customer list audience \[name\]/u,
  );

  await cellOf(page, 2, 0).click();
  await cellOf(page, 3, 0).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete leads' }).click();
  await expect(listNames(page)).toHaveText(['Ada Moss', 'Dan Webb']);
  await expect(page.getByText('2 leads deleted')).toBeVisible();

  await page.getByRole('columnheader', { name: 'Share' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Rename column' }).click();
  const field = page.getByRole('textbox', { name: 'Column name' });
  await field.fill('company');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Another column has this name.')).toBeVisible();
  await field.fill('Discount');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('columnheader', { name: 'Discount' })).toBeVisible();
  await page.getByRole('columnheader', { name: 'Discount' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Delete column' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete column' }).click();
  await expect(page.getByRole('columnheader', { name: 'Discount' })).toHaveCount(0);

  await page.getByRole('button', { name: 'List actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete list' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete list' }).click();
  await expect(page).toHaveURL('/lists');
  await expect(page.getByRole('main').getByText(name)).toHaveCount(0);
});

test('reaches the last of many leads at once', async ({ page }, { testId }) => {
  test.slow();
  const rows = Array.from({ length: 5000 }, (_, index) => `Lead number ${index + 1},Alder`);
  await importLeads(page, {
    content: ['Name,Company', ...rows].join('\n'),
    name: `Many ${testId}`,
  });
  await expect(page.getByRole('grid')).toHaveAttribute('aria-rowcount', '5001');
  await cellOf(page, 1, 1).click();
  await page.keyboard.press('ControlOrMeta+End');
  const last = page.getByRole('row').last();
  await expect(last.getByRole('rowheader')).toHaveText('Lead number 5000');
  await expect(last.locator('td').last()).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
  ).toBeLessThanOrEqual(0);
  expect(await page.getByRole('row').count()).toBeLessThan(100);

  await page.keyboard.press('ControlOrMeta+Home');
  await expect(cellOf(page, 1, 0)).toBeFocused();
  await expect(cellOf(page, 1, 1)).toHaveText('Lead number 1');
});
