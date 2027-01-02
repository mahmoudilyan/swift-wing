import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { findOverflow } from './find-overflow.ts';
import { importLeads, importMore } from './import-leads.ts';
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
    'We take them out of your audiences within a day. You also have to ask each ad platform to delete their details. Send them this text from tomorrow on.',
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

const dated = [
  'Name,Company,Agreed to ads on,How they agreed to ads',
  'Ada Moss,Kestrel,2026-04-03,Form at our fair',
  'Ben Hart,Alder & Rowe,2026-04-04,Form at our fair',
  'Cleo Ruiz,Juniper,,',
  'Dan Webb,Osprey,2026-04-05,Form at our fair',
].join('\n');
const wrongDay = 'Enter a day that is not in the future, like 2026-04-03.';
const fillIn = "Fill in 'How they agreed to ads' too. Without it the date does not count.";
const oneGone =
  'The date is gone from this list only. Did this person withdraw? Put them on do not contact.';
const twoGone =
  'The dates are gone from this list only. Did these 2 people withdraw? Put them on do not contact.';
const sizes = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

async function expectFitsEverywhere(page: Page, words: string) {
  for (const size of sizes) {
    const where = `${size.width} px`;
    await page.setViewportSize(size);
    await expect(page.getByText(words).filter({ visible: true }), where).toBeVisible();
    await page
      .getByText('Dan Webb', { exact: true })
      .filter({ visible: true })
      .evaluate((lead) => {
        lead.scrollIntoView({ block: 'center' });
      });
    expect(await findOverflow(page), where).toBe(0);
    expect(await findWcagViolations(page), where).toEqual([]);
  }
}

async function expectFitsPhones(page: Page) {
  for (const size of [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    expect(await findOverflow(page), `${size.width} px`).toBe(0);
    expect(await findWcagViolations(page), `${size.width} px`).toEqual([]);
  }
}

test('refuses a day that cannot be read, and says when a date does not count', async ({ page }, {
  testId,
}) => {
  await importLeads(page, { content: dated, name: `Days ${testId}` });
  const day = cellOf(page, 3, 3);
  await day.click();
  await page.keyboard.type('03/04/2026');
  await page.keyboard.press('Enter');
  await expect(day.getByRole('alert')).toHaveText(wrongDay);
  await expect(day.getByRole('textbox')).toHaveAccessibleDescription(wrongDay);
  expect(await findWcagViolations(page)).toEqual([]);

  await day.getByRole('textbox').fill('3 April 2026');
  await page.keyboard.press('Enter');
  await expect(day).toHaveText('2026-04-03');
  const words = page.getByRole('status').filter({ hasText: 'the date does not count' });
  await expect(words).toHaveText(fillIn);
  await expectFitsEverywhere(page, fillIn);

  await cellOf(page, 3, 4).click();
  await page.keyboard.type('Yes');
  await page.keyboard.press('Enter');
  await expect(words).toHaveText(
    'Yes or no is not enough. Say how they agreed. Until then the date does not count.',
  );
  await cellOf(page, 3, 4).dblclick();
  await page.keyboard.type(', on our form');
  await page.keyboard.press('Enter');
  await expect(cellOf(page, 3, 4)).toHaveText('Yes, on our form');
  await expect(words).toHaveCount(0);
});

test('empties several dates in a row, and offers do not contact for these people', async ({
  page,
}, { testId }) => {
  await importLeads(page, { content: dated, name: `Withdrawn ${testId}` });
  await cellOf(page, 1, 3).click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('status').filter({ hasText: 'The date' })).toHaveText(oneGone);
  await expect(cellOf(page, 2, 3)).toBeFocused();
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('status').filter({ hasText: 'The date' })).toHaveText(twoGone);
  await expect(cellOf(page, 3, 3)).toBeFocused();
  await expectFitsEverywhere(page, twoGone);

  await page.getByRole('button', { name: "Don't contact" }).click();
  const question = page.getByRole('dialog', { name: "Don't contact 2 leads?" });
  await question.getByRole('button', { name: "Don't contact" }).click();
  await expect(page.getByText('2 leads will not be contacted')).toBeVisible();
  await expect(cellOf(page, 3, 3)).toBeFocused();
  await page.reload();
  await expect(cellOf(page, 4, 3)).toHaveText('2026-04-05');
  await expect(cellOf(page, 1, 3)).toHaveText('');
  await expect(cellOf(page, 2, 3)).toHaveText('');

  await page.getByRole('columnheader', { name: 'Agreed to ads on' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Delete column' }).click();
  await expect(question.or(page.getByRole('dialog'))).toContainText(
    'The dates go from this list only. To stop ads for somebody everywhere, put them on do not contact.',
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Delete column' }).click();
  await expect(page.getByRole('columnheader', { name: 'Agreed to ads on' })).toHaveCount(0);
  await expectFitsEverywhere(page, `${oneGone} Tick their row, then choose Don't contact.`);
});

test('keeps every open question about dates until it is answered', async ({ page }, { testId }) => {
  test.slow();
  await importLeads(page, { content: dated, name: `Questions ${testId}` });
  const words = page.getByRole('status').filter({ hasText: 'date' });
  await cellOf(page, 1, 3).click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Delete');
  await expect(words).toHaveText(twoGone);
  await cellOf(page, 3, 3).click();
  await page.keyboard.type('2026-04-03');
  await page.keyboard.press('Enter');
  await expect(words).toHaveText(`${twoGone}${fillIn}`);
  await expectFitsEverywhere(page, twoGone);
  await cellOf(page, 3, 4).click();
  await page.keyboard.type('Form');
  await page.keyboard.press('Enter');
  await expect(words).toHaveText(twoGone);

  const back =
    'Name,Company,Agreed to ads on,How they agreed to ads\nAda Moss,Kestrel,2026-06-01,Form';
  await importMore(page, back);
  await expect(cellOf(page, 1, 3)).toHaveText('2026-06-01');
  await expect(words).toHaveText(oneGone);

  await page.getByRole('button', { name: 'Dismiss' }).focus();
  await page.keyboard.press('Enter');
  await expect(words).toHaveCount(0);
  await expect(page.getByRole('grid').locator(':focus')).toHaveCount(1);

  await page.getByRole('columnheader', { name: 'How they agreed' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Delete column' }).click();
  await expect(page.getByRole('dialog')).toContainText(
    'Without it, the dates in this list do not count.',
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Delete column' }).click();
  await expect(page.getByRole('columnheader', { name: 'How they agreed' })).toHaveCount(0);
  await expect(page.getByRole('grid').locator(':focus')).toHaveCount(1);
});

test('another message leaves an open offer, until all of it is answered', async ({ page }, {
  testId,
}) => {
  await importLeads(page, { content: dated, name: `Offer ${testId}` });
  await cellOf(page, 1, 3).click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Delete');
  const words = page.getByRole('status').filter({ hasText: 'The date' });
  await expect(words).toHaveText(twoGone);

  await page.getByRole('columnheader', { name: 'Agreed to ads on' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Delete column' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete column' }).click();
  const ofColumn = `${oneGone} Tick their row, then choose Don't contact.`;
  await expect(words).toHaveText([ofColumn, twoGone]);
  await expectFitsEverywhere(page, twoGone);

  await page.getByRole('button', { name: "Don't contact" }).click();
  const question = page.getByRole('dialog', { name: "Don't contact 2 leads?" });
  await question.getByRole('button', { name: "Don't contact" }).click();
  await expect(page.getByText('2 leads will not be contacted')).toBeVisible();
  await expect(words).toHaveCount(0);
});

test('leads deleted with the tick for all are not asked about any more', async ({ page }, {
  testId,
}) => {
  await importLeads(page, { content: dated, name: `All ${testId}` });
  await cellOf(page, 1, 3).click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Delete');
  const words = page.getByRole('status').filter({ hasText: 'The date' });
  await expect(words).toHaveText(twoGone);

  await page.getByRole('searchbox', { name: 'Search leads' }).fill('Kestrel');
  await expect(page.getByText('Ben Hart', { exact: true })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Select every lead' }).check();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete lead' }).click();
  await expect(page.getByText('1 lead deleted')).toBeVisible();
  await expect(words).toHaveText(oneGone);

  await page.getByRole('button', { name: "Don't contact" }).click();
  await page
    .getByRole('dialog', { name: "Don't contact Ben Hart?" })
    .getByRole('button', { name: "Don't contact" })
    .click();
  await expect(page.getByText('Ben Hart will not be contacted')).toBeVisible();
  await expect(words).toHaveCount(0);
});

test('a tablet can press a cell and the button of the message', async ({ page }, { testId }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await importLeads(page, { content: dated, name: `Tablet ${testId}` });
  await cellOf(page, 1, 3).click();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: "Don't contact" }).click();
  await expect(page.getByRole('dialog', { name: "Don't contact Ada Moss?" })).toBeVisible();
});

test('the active cell stays in sight when a message appears', async ({ page }, { testId }) => {
  const rows = Array.from({ length: 200 }, (_, index) => `Lead ${index + 1},Alder,2026-04-03,Form`);
  await importLeads(page, {
    content: ['Name,Company,Agreed to ads on,How they agreed to ads', ...rows].join('\n'),
    name: `Low ${testId}`,
  });
  await expect(page.getByRole('grid')).toHaveAttribute('aria-rowcount', '201');
  const bottom = await page.getByRole('grid').evaluate((grid) => {
    const scroller = grid.parentElement?.parentElement;
    return scroller?.getBoundingClientRect().bottom ?? 0;
  });
  const cells = await page
    .getByRole('row')
    .evaluateAll((all) => all.map((row) => row.getBoundingClientRect().bottom));
  const last = cells.findLastIndex((end) => end <= bottom);
  await cellOf(page, last, 3).click();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('status').filter({ hasText: 'The date' })).toHaveText(oneGone);
  await expect(page.locator('td:focus')).toBeInViewport({ ratio: 1 });
});

test('a phone says the same about a wrong, an uncounted and a deleted date', async ({ page }, {
  testId,
}) => {
  await importLeads(page, { content: dated, name: `Phone ${testId}` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('link', { name: /Cleo Ruiz/ }).click();
  const title = page.getByRole('heading', { level: 1, name: 'Lead 3 of 4' });
  await expect(title).toBeFocused();
  const edit = async (label: string, value: string) => {
    await page.getByRole('textbox', { name: label }).fill(value);
    await page.getByRole('button', { name: 'Save' }).click();
  };
  const openValues = async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit values' }).click();
  };
  await openValues();
  await edit('Agreed to ads on', 'last spring');
  const day = page.getByRole('textbox', { name: 'Agreed to ads on' });
  await expect(day).toBeFocused();
  await expect(day).toHaveAccessibleDescription(wrongDay);
  await expect(page.getByText('Check your connection')).toHaveCount(0);
  await expectFitsPhones(page);

  await edit('Agreed to ads on', '3 April 2026');
  await expect(page.getByText(fillIn).filter({ visible: true })).toBeVisible();
  await expect(title).toBeFocused();
  await expectFitsPhones(page);

  await openValues();
  await edit('Agreed to ads on', '');
  await expect(page.getByText(oneGone).filter({ visible: true })).toBeVisible();
  await expectFitsPhones(page);
  await page.getByRole('button', { name: "Don't contact" }).click();
  await page.getByRole('dialog').getByRole('button', { name: "Don't contact" }).click();
  await expect(
    page.getByText('Cleo Ruiz will not be contacted').filter({ visible: true }),
  ).toBeVisible();
  await expect(title).toBeFocused();
  await expectFitsPhones(page);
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
