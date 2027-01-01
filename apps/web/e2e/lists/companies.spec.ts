import type { Page } from '@playwright/test';
import { expect, expectAccessible, findRows, phone, test } from './open-lists.ts';

const examples = 'Some of the companies';
const start = '/lists/new?technologies=salla,zid&countries=gulf';
const gulf = ['Saudi Arabia', 'United Arab Emirates', 'Kuwait', 'Qatar', 'Bahrain', 'Oman'];

const findMatches = (page: Page) =>
  page.getByRole('region', { name: 'Who matches' }).getByRole('status');
const findUnknown = (page: Page) =>
  page.getByRole('checkbox', { name: /with no country at the source$/ });
const findWait = (page: Page) =>
  page.getByText(
    /^YouCan asked us to slow down\. \d+ of \d+ companies were added\. The search goes on .+ Waiting costs nothing\.$/,
  );
const chips = (page: Page) => page.getByRole('button', { name: /^Remove / });

async function choose(page: Page, field: string, typed: string, option: string) {
  const input = page.getByRole('combobox', { name: field });
  await input.fill(typed);
  await page.getByRole('option', { name: option, exact: true }).click();
  await page.keyboard.press('Escape');
}

test('makes one list of stores in the Gulf, however often the button is pressed', async ({
  page,
  prepare,
}) => {
  await prepare.clear();
  await page.goto(start);
  await expect(findMatches(page)).toHaveText(
    /^\d+ stores match\. \d+ in the Gulf, \d+ with no country at the source\.$/,
    { timeout: 20_000 },
  );
  await expect(findUnknown(page)).toBeChecked();
  await expect(findRows(page, examples)).toHaveCount(11);
  await expect(page.getByRole('textbox', { name: 'List name' })).toHaveValue(
    'Stores on Salla and Zid in the Gulf',
  );
  await expectAccessible(page);

  await page.getByRole('textbox', { name: 'Companies to add' }).fill('25');
  await expect(page.getByText('5 credits', { exact: true })).toBeVisible();
  await expect(page.getByText('0.2 for each company that is added. 1,000 left.')).toBeVisible();
  await page.getByRole('button', { name: 'Create list' }).dblclick();

  await expect(
    page.getByRole('heading', { level: 1, name: 'Stores on Salla and Zid in the Gulf' }),
  ).toBeVisible();
  await expect(page.getByText('25 companies were added')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/^Left out at no cost: \d+ that are gone/)).toBeVisible();
  await expect(page.getByText('25 leads', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Checked' })).toBeAttached();
  await expectAccessible(page);

  await page.goto('/lists');
  await expect(findRows(page)).toHaveCount(2);
  await expect(findRows(page).nth(1)).toHaveText(
    /^Stores on Salla and Zid in the GulfCompanies25.*5$/,
  );
  await expect(page.getByText('995 credits left')).toBeVisible();
});

test('says that it waits for a busy store host, and stops when asked', async ({
  page,
  prepare,
}) => {
  await prepare.clear();
  await page.goto('/lists/new?technologies=youcan&countries=gulf');
  await expect(findMatches(page)).toHaveText(/stores match/, { timeout: 20_000 });
  await page.getByRole('textbox', { name: 'Companies to add' }).fill('18');
  await expect(page.getByText(/^Takes about a minute, or longer/)).toBeVisible();
  await page.getByRole('button', { name: 'Create list' }).click();

  await expect(findWait(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^Waiting for YouCan, \d+ of 18$/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText(/^The search was stopped after \d+ of 18 companies$/)).toBeVisible();
  await expect(findWait(page)).toHaveCount(0);
  await expectAccessible(page);
});

test('offers no ready-made search on the empty page or in a new list', async ({
  page,
  prepare,
}) => {
  await prepare.clear();
  await page.goto('/lists');
  await expect(page.getByRole('link', { name: 'New list' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Stores on/ })).toHaveCount(0);
  await expectAccessible(page);

  await page.goto('/lists/new');
  await expect(findMatches(page)).toHaveText('Add a rule to see who matches.');
  await expect(page.getByRole('button', { name: /^Stores on/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('searches by hand, in Arabic too, and shows both numbers before anything is paid', async ({
  page,
  prepare,
}) => {
  await prepare.shareFilled();
  await page.goto('/lists/new?source=companies');
  await expect(findMatches(page)).toHaveText('Choose a tool to see which companies use it.');
  await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
  await expect(page.getByText('Choose what their website uses first.')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('combobox', { name: 'Their website uses' }).click();
  await expect(page.getByRole('group', { name: 'Online stores' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Pay in installments' })).toBeVisible();
  await choose(page, 'Their website uses', 'سلة', 'Salla');
  await page.getByRole('button', { name: 'Gulf', exact: true }).click();
  await expect(chips(page)).toHaveCount(7);
  await expect(findMatches(page)).toHaveText(/^\d+ stores match\. \d+ in the Gulf/, {
    timeout: 20_000,
  });

  await findUnknown(page).uncheck();
  await expect(findMatches(page)).toHaveText(
    /^\d+ stores match\. \d+ in the Gulf\. \d+ with no country at the source left out\.$/,
  );
  const countries = findRows(page, examples).getByRole('cell').and(page.locator(':nth-child(2)'));
  for (const country of await countries.allTextContents()) {
    expect(gulf).toContain(country);
  }

  await choose(page, 'Does not use', 'تابي', 'Tabby');
  await expect(findMatches(page)).toHaveText(/^Up to \d+ stores match/);
  await expect(
    page.getByText(
      'Whether a website has no Tabby is only known once it is checked, so you may get fewer.',
    ),
  ).toBeVisible();
  await expect(findRows(page, examples).filter({ hasText: 'Tabby' })).toHaveCount(0);
  await expectAccessible(page);

  await choose(page, 'Their website uses', 'zid', 'Zid');
  await expect(page.getByText(/^Only Salla stores show for certain/)).toBeVisible();
  await page.getByText('All of these').click();
  await expect(findMatches(page)).toHaveText(/^0 stores match\./, { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'No company matches' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
  await expectAccessible(page);
});

test('leaves out WooCommerce websites that sell next to nothing', async ({ page, prepare }) => {
  await prepare.clear();
  await page.goto(start);
  const few = page.getByRole('checkbox', {
    name: 'WooCommerce websites with fewer than 5 products for sale',
  });
  await expect(findMatches(page)).toHaveText(/stores match/, { timeout: 20_000 });
  await expect(few).toHaveCount(0);

  await page.goto('/lists/new?technologies=woocommerce');
  await expect(findMatches(page)).toHaveText(/^\d+ stores match/, { timeout: 20_000 });
  const shown = await findRows(page, examples).count();
  await expect(few).not.toBeChecked();
  await few.check();
  await expect(findMatches(page)).toHaveText(/^Up to \d+ stores match/);
  await expect(page.getByText(/^Whether a website sells 5 products or more is only/)).toBeVisible();
  expect(await findRows(page, examples).count()).toBeLessThanOrEqual(shown);
  await expectAccessible(page);

  await page.getByRole('textbox', { name: 'Companies to add' }).fill('5');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByText('5 companies were added')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/^Left out at no cost: /)).toBeVisible();
});

test('asks again after a failure, and says when the day is used up', async ({ page, prepare }) => {
  await prepare.shareFilled();
  await page.route('**/lists/new/preview*', (route) => route.abort());
  await page.goto(start);
  await expect(findMatches(page)).toHaveText('We could not count the companies.');
  await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
  await expectAccessible(page);
  await page.unroute('**/lists/new/preview*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(findMatches(page)).toHaveText(/stores match/, { timeout: 20_000 });

  const error = 'This workspace tried many different searches today.';
  await page.route('**/lists/new/preview*', (route) =>
    route.fulfill({ json: { error, code: 'too_many_searches' } }),
  );
  await choose(page, 'Their website uses', 'shopify', 'Shopify');
  await expect(findMatches(page)).toHaveText(error);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expectAccessible(page);
});

test('shows that it is counting, with the last count in sight', async ({ page, prepare }) => {
  await prepare.shareFilled();
  const answer = Promise.withResolvers<true>();
  await page.route('**/lists/new/preview*', async (route) => {
    await answer.promise;
    await route.continue();
  });
  await page.goto(start);
  const counting = page.getByRole('region', { name: 'Who matches' }).getByText('Counting');
  await expect(counting).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
  await expectAccessible(page);
  answer.resolve(true);
  await expect(counting).toHaveCount(0, { timeout: 20_000 });
  await expect(findRows(page, examples)).toHaveCount(11);
});

test('does not promise companies where none can be found', async ({ page, prepare }) => {
  await prepare.turnSearchOff();
  await page.goto(start);
  await expect(findMatches(page)).toHaveText('Finding companies is not set up on this server.');
  await expect(page.getByRole('button', { name: 'Create list' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /^Stores on/ })).toHaveCount(0);
  await expectAccessible(page);
});

test('says what the credits left can pay, and keeps what was chosen', async ({ page, prepare }) => {
  await prepare.clear();
  await page.goto(start);
  await expect(findMatches(page)).toHaveText(/stores match/, { timeout: 20_000 });
  await page.getByRole('textbox', { name: 'List name' }).fill('');
  await page.getByRole('textbox', { name: 'Companies to add' }).fill('5001');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByText('Enter a list name.')).toBeVisible();
  await expect(
    page.getByText('You have 1,000 credits left, enough for 5,000 companies.'),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'List name' })).toBeFocused();
  await expectAccessible(page);

  await page.getByText('New people', { exact: true }).click();
  await expect(findMatches(page)).toHaveText('Add a rule to see who matches.');
  await page.getByText('Companies', { exact: true }).click();
  await expect(chips(page)).toHaveCount(8);
  await expect(page.getByRole('textbox', { name: 'Companies to add' })).toHaveValue('5,001');
});

test.describe('on a phone', () => {
  test.use({ viewport: phone, hasTouch: true });

  test('adds companies to a list that exists', async ({ page, prepare }) => {
    test.slow();
    const { food } = await prepare.fill();
    await page.goto(`/lists/new?into=${food}&source=companies`);
    await expect(page).toHaveTitle(/^Find companies for .* \| Swiftwing$/);
    await expect(page.getByRole('radiogroup', { name: 'Where the leads come from' })).toHaveCount(
      0,
    );
    await choose(page, 'Their website uses', 'zid', 'Zid');
    await page.getByRole('button', { name: 'MENA' }).tap();
    await expect(page.getByText(/^\d+ stores match$/).last()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('list', { name: examples }).getByRole('listitem')).toHaveCount(10);
    await expectAccessible(page);

    await page.getByRole('textbox', { name: 'Companies to add' }).fill('5');
    await expect(page.getByText(/^1 credit of [\d,.]+$/)).toBeVisible();
    await page.getByRole('button', { name: 'Add 5 companies' }).tap();
    await expect(page).toHaveURL(`/lists/${food}`);
    await expect(page.getByText('5 companies were added')).toBeVisible({ timeout: 30_000 });
    await expectAccessible(page);
  });

  test('waits for a busy store host and goes on by itself', async ({ page, prepare }) => {
    await prepare.clear();
    await page.goto('/lists/new?technologies=youcan&countries=MA');
    await expect(page.getByText(/stores match$/).last()).toBeVisible({ timeout: 20_000 });
    await page.getByRole('textbox', { name: 'Companies to add' }).fill('6');
    await expect(page.getByText(/^Takes about a minute, or longer/)).toBeVisible();
    await page.getByRole('button', { name: 'Add 6 companies' }).tap();
    await expect(findWait(page)).toBeVisible({ timeout: 20_000 });
    await expectAccessible(page);
    await expect(page.getByText(/^6 companies were added/)).toBeVisible({ timeout: 25_000 });
    await expect(findWait(page)).toHaveCount(0);
  });
});
