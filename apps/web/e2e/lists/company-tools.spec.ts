import type { Page } from '@playwright/test';
import { expect, expectAccessible, findRows, phone, test } from './open-lists.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { editRule, findMatches, findRule } from './rule-editor.ts';

const costNote = '5 credits for each company, 0.1 for each person.';
const nobodyNote = /^Each company you look in counts, also when nobody there fits\./;

async function askForTool(page: Page, typed: string) {
  const rule = findRule(page, 1);
  await editRule(page, rule, { field: 'Company uses' });
  const values = rule.getByRole('combobox', { name: 'Values' });
  await values.pressSequentially(typed);
  return { rule, values };
}

function readCompanies(text: string | null) {
  return Number(/^([\d,]+) companies match$/.exec(text ?? '')?.[1]?.replaceAll(',', ''));
}

test('finds people at the companies that use a tool, with a keyboard alone', async ({
  page,
  prepare,
}) => {
  await prepare.clear();
  await page.goto('/lists/new');
  const { rule, values } = await askForTool(page, 'cla');
  await expect(rule.getByRole('status')).toHaveText(/^\d+ tools? found$/);
  const option = page.getByRole('option', { name: /^Clay [\d,]+ companies$/ });
  await expect(option).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await values.press('ArrowDown');
  await values.press('Enter');
  await expect(rule.getByRole('button', { name: 'Remove Clay' })).toBeVisible();
  await values.press('Escape');

  await expect(findMatches(page)).toHaveText(/^[\d,]+ companies match$/);
  const total = readCompanies(await findMatches(page).textContent());
  expect(total).toBeGreaterThan(20);
  await expect(page.getByText(/people at the first one are below\.$/)).toBeVisible();
  const companies = page.getByRole('textbox', { name: 'Companies to look in' });
  const people = page.getByRole('textbox', { name: 'People to add' });
  await expect(companies).toHaveValue('20');
  await expect(people).toHaveValue('200');
  await expect(page.getByText('At most 120 credits', { exact: true })).toBeVisible();
  await expect(page.getByText(`${costNote} 1,000 left.`)).toBeVisible();
  await expect(page.getByText(nobodyNote)).toBeVisible();
  await expectAccessible(page);

  await companies.fill(String(total + 1));
  await page.getByRole('textbox', { name: 'List name' }).fill('Clay users');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(companies).toHaveAccessibleDescription(
    `Only ${total.toLocaleString('en-US')} companies match.`,
  );
  await expect(companies).toBeFocused();
  await expectAccessible(page);
  await companies.fill('3');
  await people.fill('2');
  await expect(page.getByText('At most 15.2 credits', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Create list' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Clay users' })).toBeVisible();
  await expect(async () => {
    await page.goto('/lists');
    await expect(findRows(page).nth(1)).toHaveText('Clay usersPeople search2Not runJust now15.2', {
      timeout: 1000,
    });
  }).toPass();
  await expect(page.getByText('984.8 credits left')).toBeVisible();
});

test('says what the credits left can pay', async ({ page, prepare }) => {
  await prepare.clear();
  await page.goto('/lists/new');
  await editRule(page, findRule(page, 1), { field: 'Company uses', values: ['Clay'] });
  await expect(findMatches(page)).toHaveText(/companies match$/);
  await page.getByRole('textbox', { name: 'List name' }).fill('Too many');
  await page.getByRole('textbox', { name: 'People to add' }).fill('9001');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(
    page.getByText('After the companies you have 900 credits left, enough for 9,000 people.'),
  ).toBeVisible();
  await page.getByRole('textbox', { name: 'Companies to look in' }).fill('201');
  await expect(
    page.getByText('You have 1,000 credits left, enough for 200 companies.'),
  ).toBeVisible();
});

test('refuses a tool that does not count for everyone, and names one nobody knows', async ({
  page,
  prepare,
}) => {
  await prepare.shareFilled();
  await page.goto('/lists/new');
  const { rule, values } = await askForTool(page, 'Zzz tool');
  await expect(page.getByText('No tool has that name').last()).toBeVisible();
  await values.press('Enter');
  await expect(findMatches(page)).toHaveText(
    '0 companies match. Company uses matches nobody. Check the spelling, or try another value.',
  );

  await rule.getByRole('button', { name: 'Remove Zzz tool' }).click();
  await editRule(page, rule, { values: ['Clay'] });
  await page.getByRole('button', { name: 'Add rule' }).click();
  await editRule(page, findRule(page, 2), { values: ['Plant manager'] });
  await page.getByRole('combobox', { name: 'Match' }).click();
  await page.getByRole('option', { name: 'any', exact: true }).click();
  await expect(findMatches(page)).toHaveText(
    'Company uses has to count for everyone. Put it outside the “any” group.',
  );
  await expectAccessible(page);
});

test('can still take a typed name when tools cannot be looked up', async ({ page, prepare }) => {
  await prepare.shareFilled();
  await page.goto('/lists/new');
  await page.route('**/lists/new/tools*', (route) => route.abort());
  const { rule, values } = await askForTool(page, 'Clay');
  await expect(
    page.getByText('We could not look up tools. You can still type the full name.').last(),
  ).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await values.press('Enter');
  await expect(rule.getByRole('button', { name: 'Remove Clay' })).toBeVisible();
  await expect(findMatches(page)).toHaveText(/^[\d,]+ companies match$/);
});

async function expectStoreep(page: Page) {
  await expect(page.getByRole('combobox', { name: 'Their website uses' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Remove Storeep' })).toBeVisible();
  await expect(findMatches(page)).toHaveText(/^\d+ stores match/, { timeout: 20_000 });
  await expectAccessible(page);
}

test('leads to the stores on a platform that the people source does not know', async ({
  page,
  prepare,
}) => {
  await prepare.clear();
  await page.goto('/lists/new');
  const { rule, values } = await askForTool(page, 'storeep');
  await expect(rule.getByRole('status')).toHaveText('Stores on Storeep: under Companies');
  await expect(page.getByRole('option', { name: 'Stores on Storeep In Companies' })).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await values.press('ArrowDown');
  await values.press('Enter');
  await expectStoreep(page);

  await page.getByText('New people', { exact: true }).click();
  await expect(rule.getByRole('combobox', { name: 'Field' })).toHaveValue('Company uses');
  await expect(rule.getByRole('button', { name: 'Remove Storeep' })).toHaveCount(0);
  await editRule(page, rule, { values: ['storeep'] });
  await expect(page.getByText(/^Stores on Storeep can be found under Companies/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Look under Companies' }).click();
  await expectStoreep(page);
});

test.describe('on a phone', () => {
  test.use({ viewport: phone, hasTouch: true });

  test('suggests tools, and shows the whole price', async ({ page, prepare }) => {
    await prepare.clear();
    await page.goto('/lists/new');
    await page.getByRole('button', { name: /^Job title/ }).tap();
    const rule = page.getByRole('dialog');
    await editRule(page, rule, { field: 'Company uses' });
    await rule.getByRole('combobox', { name: 'Values' }).pressSequentially('cla');
    const option = page.getByRole('option', { name: /^Clay / });
    await expect(option).toBeVisible();
    await expectAccessible(page);
    await option.tap();
    await expect(rule.getByRole('button', { name: 'Remove Clay' })).toBeVisible();
    await rule.getByRole('button', { name: 'Done' }).tap();

    await expect(page.getByText(/^[\d,]+ companies match$/).last()).toBeVisible();
    await expect(page.getByText('At most 120 credits of 1,000')).toBeVisible();
    await expect(page.getByText(nobodyNote)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Companies to look in' })).toHaveValue('20');
    await expectAccessible(page);
  });

  test('leads to the stores on a platform', async ({ page, prepare }) => {
    await prepare.clear();
    await page.goto('/lists/new');
    await page.getByRole('button', { name: /^Job title/ }).tap();
    const rule = page.getByRole('dialog');
    await editRule(page, rule, { field: 'Company uses' });
    await rule.getByRole('combobox', { name: 'Values' }).pressSequentially('storeep');
    await page.getByRole('option', { name: 'Stores on Storeep In Companies' }).tap();
    await expect(rule).toHaveCount(0);
    await expectStoreep(page);
  });
});
