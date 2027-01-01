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
  await expect(panel.getByRole('listitem').filter({ hasText: 'TikTok followers' })).toContainText(
    'The list has no websites',
  );

  await panel.getByRole('radiogroup', { name: 'Kind of column' }).getByText('Store').click();
  await expect(panel.getByRole('listitem')).toHaveCount(10);
  await expect(panel.getByRole('button', { name: 'Job title' })).toHaveCount(0);
});

test('finds a column by typing and says when there is none', async ({ page, open }) => {
  await open(answer(withWebsite), address);
  const panel = findPanel(page);
  const search = panel.getByRole('searchbox', { name: 'Search columns' });

  await search.fill('tik');
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  await expect(panel.getByRole('button', { name: 'TikTok Needs' })).toBeVisible();
  await search.fill('fax');
  await expect(panel.getByRole('status')).toHaveText('No column matches "fax".');
  await panel.getByRole('button', { name: 'Clear search' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(22);
});

test('a column is set up by keyboard, and going back keeps the place', async ({ page, open }) => {
  await open(answer(withWebsite), address);
  const panel = findPanel(page);
  await expect(async () => {
    await panel.getByRole('button', { name: 'Job title' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(panel.getByRole('button', { name: 'Industry Needs' })).toBeFocused({
      timeout: 500,
    });
  }).toPass();
  await page.keyboard.press('End');
  const metaAds = panel.getByRole('button', { name: 'Runs Meta ads now' });
  await expect(metaAds).toBeFocused();
  await expect(metaAds).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press('Enter');

  await expect(panel.getByRole('heading', { name: 'Runs Meta ads now' })).toBeFocused();
  await expect(panel.getByRole('combobox', { name: 'Take the website from' })).toHaveValue(
    'Website',
  );
  await expect(panel).toContainText('Most for one lead0.1 credits');
  await expect(panel).toContainText('These sources charge without an answer too');
  await panel.getByRole('button', { name: 'Back to columns' }).click();
  await expect(metaAds).toBeFocused();
});

test('a website column is free', async ({ page, open }) => {
  await open(answer(withWebsite), address);
  const panel = findPanel(page);
  await panel.getByRole('button', { name: 'Snapchat' }).click();
  await expect(panel).toContainText('Most for one leadFree');
  await expect(panel).not.toContainText('These sources charge');
});

test('a personal email is taken from the founder, and says how it is used', async ({
  page,
  open,
}) => {
  const founder = makeColumn(7, { name: 'Founder LinkedIn', field: 'founder_linkedin' });
  const body = {
    ...withWebsite,
    columns: [
      ...withWebsite.columns.filter(({ field }) => field !== 'linkedin_url'),
      { id: founder.id, name: founder.name, field: founder.field },
    ],
  };
  await open(answer(body), address);
  const panel = findPanel(page);
  await panel.getByRole('button', { name: 'Personal email Needs a LinkedIn profile' }).click();

  await expect(panel.getByRole('combobox', { name: 'Take the LinkedIn profile from' })).toHaveValue(
    'Founder LinkedIn',
  );
  await expect(panel).toContainText('People on Do not contact are not looked up.');
  await expect(panel).toContainText('so none will be asked. Raise the limit in Settings first.');
  await expectAccessible(page);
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
  await panel.getByRole('button', { name: 'TikTok Needs' }).click();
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
