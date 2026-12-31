import type { Page } from '@playwright/test';
import {
  answerList,
  enrichmentOptions,
  listAddress,
  makeColumn,
  makeHead,
} from './example-lists.ts';
import { expect, expectAccessible, phone, test, wide } from './open-leads.ts';

const website = makeColumn(6, { name: 'Website', field: 'company_domain' });
const withWebsite = {
  ...enrichmentOptions,
  columns: [
    ...enrichmentOptions.columns,
    { id: website.id, name: 'Website', field: website.field },
  ],
};
const answer = (body: typeof enrichmentOptions) => ({
  ...answerList(makeHead()),
  [`GET ${listAddress}/enrichment-options`]: { body },
});
const address = `${listAddress}/add-column`;
const findPanel = (page: Page) => page.getByRole('complementary');

test('groups the columns and says what each needs and costs', async ({ page, open }) => {
  await open(answer(enrichmentOptions), address);
  const panel = findPanel(page);

  await expect(panel.getByRole('heading', { level: 3 })).toHaveText([
    'People',
    'Store',
    'Social and Ads',
  ]);
  await expect(panel.getByRole('button', { name: /^Job title/ })).toHaveAccessibleName(
    'Job title Needs a name and a company Up to 0.4 credits',
  );
  await expect(panel.getByRole('listitem').filter({ hasText: 'Work email' })).toContainText(
    'Already in this list',
  );
  await expect(panel.getByRole('listitem').filter({ hasText: 'TikTok' })).toContainText(
    'The list has no websites',
  );

  await panel.getByRole('radiogroup', { name: 'Kind of column' }).getByText('Store').click();
  await expect(panel.getByRole('listitem')).toHaveCount(4);
  await expect(panel.getByRole('button', { name: 'Job title' })).toHaveCount(0);
});

test('finds a column by typing and says when there is none', async ({ page, open }) => {
  await open(answer(withWebsite), address);
  const panel = findPanel(page);
  const search = panel.getByRole('searchbox', { name: 'Search columns' });

  await search.fill('tik');
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await expect(panel.getByRole('button', { name: 'TikTok' })).toBeVisible();
  await search.fill('fax');
  await expect(panel.getByRole('status')).toHaveText('No column matches "fax".');
  await panel.getByRole('button', { name: 'Clear search' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(10);
});

test('a column is set up by keyboard, and going back keeps the place', async ({ page, open }) => {
  await open(answer(withWebsite), address);
  const panel = findPanel(page);
  await panel.getByRole('button', { name: 'Job title' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(panel.getByRole('button', { name: 'Commercial registration' })).toBeFocused();
  await page.keyboard.press('End');
  const snapchat = panel.getByRole('button', { name: 'Snapchat' });
  await expect(snapchat).toBeFocused();
  await expect(snapchat).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');

  await expect(panel.getByRole('heading', { name: 'Snapchat' })).toBeFocused();
  await expect(panel.getByRole('combobox', { name: 'Take the website from' })).toHaveValue(
    'Website',
  );
  await expect(panel).toContainText('Most for one leadFree');
  await panel.getByRole('button', { name: 'Back to columns' }).click();
  await expect(snapchat).toBeFocused();
});

test('says why a column was not added and shows the list again', async ({ page, open }) => {
  const error = 'TikTok was just added by somebody else.';
  await open(
    {
      ...answer(withWebsite),
      [`POST ${listAddress}/enrichment-columns`]: { status: 409, body: { error } },
    },
    address,
  );
  const panel = findPanel(page);
  await panel.getByRole('button', { name: 'TikTok' }).click();
  await panel.getByRole('button', { name: 'Add column' }).click();
  await expect(panel.getByRole('alert')).toContainText(error);
});

test('both steps can be used at every size', async ({ page, open }) => {
  await open(answer(withWebsite), address);
  const panel = findPanel(page);
  for (const size of [wide, { width: 768, height: 900 }, phone, { width: 320, height: 844 }]) {
    await page.setViewportSize(size);
    await expectAccessible(page);
    await panel.getByRole('button', { name: 'WhatsApp' }).click();
    await expectAccessible(page);
    await panel.getByRole('button', { name: 'Back to columns' }).click();
  }
});
