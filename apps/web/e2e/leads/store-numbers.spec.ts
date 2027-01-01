import type { Lead, LeadCell } from '@swift-wing/shared';
import { readRequests } from './example-api.ts';
import { exampleLeads } from './example-leads.ts';
import { answerList, listAddress, makeColumn, makeHead, textColumns } from './example-lists.ts';
import { expect, expectAccessible, findRow, phone, test } from './open-leads.ts';

const followersKey = 6;
const ratingKey = 7;
const adsKey = 8;

const columns = [
  ...textColumns,
  makeColumn(followersKey, {
    name: 'Instagram followers',
    field: 'instagram_followers',
    kind: 'waterfall',
    output: 'instagram_followers',
  }),
  makeColumn(ratingKey, {
    name: 'Google rating',
    field: 'google_rating',
    kind: 'waterfall',
    output: 'google_rating',
  }),
  makeColumn(adsKey, {
    name: 'Runs Meta ads now',
    field: 'meta_ads',
    kind: 'waterfall',
    output: 'meta_ads',
  }),
];

const found: LeadCell = { status: 'found', reason: null, tryNumber: null, isTyped: false };
const noMatch: LeadCell = { ...found, status: 'no_match' };
const noInstagram: LeadCell = { ...found, status: 'missing_input', reason: 'instagram' };

function measure(lead: Lead, isMeasured: boolean): Lead {
  const values = Object.fromEntries(
    textColumns.map(({ key }) => [key, lead.values[String(key)] ?? '']),
  );
  return {
    ...lead,
    values: isMeasured
      ? { ...values, [followersKey]: '24310', [ratingKey]: '4.6 (212)', [adsKey]: 'Yes' }
      : values,
    cells: isMeasured
      ? { [followersKey]: found, [ratingKey]: found, [adsKey]: found }
      : { [followersKey]: noInstagram, [ratingKey]: noMatch, [adsKey]: noMatch },
  };
}

const leads = exampleLeads.slice(0, 8).map((lead, index) => measure(lead, index % 2 === 0));
const answers = answerList(makeHead({ columns, leadCount: leads.length, runBar: null }), leads);
const rowsPlace = `GET ${listAddress}/rows`;

test('shows store numbers so that they are easy to compare', async ({ page, open }) => {
  await open(answers, listAddress);
  const measured = findRow(page, leads[0]?.values['1'] ?? '');
  const followers = measured.getByRole('gridcell', { name: '24,310' });
  await expect(followers).toBeVisible();
  await expect(followers).toHaveCSS('text-align', 'right');
  await expect(measured.getByRole('gridcell', { name: '4.6 212 reviews' })).toBeVisible();

  const other = findRow(page, leads[1]?.values['1'] ?? '');
  await expect(other).toContainText('No Instagram on the website');
  await expect(other).toContainText('No match');
  await expect(other).toContainText('None found');
  await expectAccessible(page);

  await page.setViewportSize(phone);
  await expect(page.getByText('No Google rating, no Meta ads').first()).toBeVisible();
  await expectAccessible(page);
});

test('filters and sorts a column by its numbers', async ({ page, open }) => {
  await open(answers, listAddress);
  await page.getByRole('columnheader', { name: 'Instagram followers' }).getByRole('button').click();
  await expect(page.getByRole('menuitem', { name: 'Sort largest first' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Filter this column' }).click();
  await expect(page.getByRole('combobox', { name: 'Comparison' })).toHaveValue('more than');
  const value = page.getByRole('textbox', { name: 'Value' });
  await value.fill('many');
  await expect(page.getByText('Enter a number.')).toBeVisible();
  await expect(value).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(page);
  await value.fill('10,000');
  await expect(page.getByText('Enter a number.')).toHaveCount(0);
  await expect
    .poll(async () => (await readRequests(rowsPlace)).at(-1)?.query)
    .toContain(`filter=${followersKey}.more_than.10`);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Sort' }).click();
  await page.getByRole('combobox', { name: 'Sort by' }).click();
  await page.getByRole('option', { name: 'Instagram followers' }).click();
  await page.getByRole('combobox', { name: 'Order' }).click();
  await expect(page.getByRole('option', { name: 'Smallest first' })).toBeVisible();
  await page.getByRole('option', { name: 'Largest first' }).click();
  await expect
    .poll(async () => (await readRequests(rowsPlace)).at(-1)?.query)
    .toContain(`sort=${followersKey}.desc`);
});
