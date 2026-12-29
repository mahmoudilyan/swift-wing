import { listPageSchema } from '@swift-wing/shared';
import { expect, expectAccessible, findRows, phone, test } from './open-lists.ts';
import type { Page } from '@playwright/test';

const operations = 'Operations leaders, spring outbound';
const names = [
  operations,
  'Clinic owners, north west',
  'Freight buyers',
  'Trade show contacts',
  'Food producers, DACH',
  'Verified emails, every list',
  'No email, call first',
];

function findNames(page: Page) {
  return findRows(page).getByRole('link');
}

test('invites to a first list when there is none', async ({ page, prepare }) => {
  await prepare.clear();
  await page.goto('/lists');

  const main = page.getByRole('main');
  await expect(page.getByRole('heading', { name: 'No lists yet' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'New list' })).toHaveCount(1);
  await expect(main.getByRole('link', { name: 'Import a CSV' })).toHaveCount(1);
  await expect(main.getByRole('searchbox')).toHaveCount(0);
  await expectAccessible(page);

  await main.getByRole('link', { name: 'Import a CSV' }).click();
  await expect(page.getByRole('dialog', { name: 'Import a CSV' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(main.getByRole('link', { name: 'Import a CSV' })).toBeFocused();
});

test.describe('with lists', () => {
  test.beforeEach(async ({ page, prepare }) => {
    await prepare.shareFilled();
    await page.goto('/lists');
  });

  test('shows where each list comes from, its emails, its last run and its cost', async ({
    page,
  }) => {
    await expect(findRows(page)).toHaveText([
      'ListMade fromLeadsEmails foundLast runChangedCredits',
      `${operations}CSV12013Running, 13 of 120Just now184`,
      'Clinic owners, north westCSV1204Paused, 4 of 120Just now40',
      'Freight buyersPeople search406Ended, 10 of 40Just now140',
      'Trade show contactsCSV87FinishedJust now72',
      'Food producers, DACHPeople search210Not runJust now210',
      'Verified emails, every listYour leads, live3030Just now0',
      'No email, call firstYour leads, live410Just now0',
    ]);
    await expect(page.getByText('7 lists')).toBeVisible();
    await expect(page.getByText('646 credits used this month')).toBeVisible();
    await expectAccessible(page);
  });

  test('sorts by any column, both ways', async ({ page }) => {
    const table = page.getByRole('region', { name: 'Lists', exact: true });
    const leads = table.getByRole('columnheader', { name: 'Leads' });
    await expect(leads).not.toHaveAttribute('aria-sort', /./);
    await leads.getByRole('button').click();
    await expect(leads).toHaveAttribute('aria-sort', 'descending');
    await expect(findNames(page).first()).toHaveText('Food producers, DACH');
    await leads.getByRole('button').press('Enter');
    await expect(leads).toHaveAttribute('aria-sort', 'ascending');
    await expect(findNames(page).first()).toHaveText('Trade show contacts');
    await expect(page).toHaveURL('/lists?sort=leads&direction=asc');

    await table.getByRole('columnheader', { name: 'List' }).getByRole('button').click();
    await expect(findNames(page)).toHaveText(names.toSorted());
  });

  test('keeps search, filters and sort in the address, and Back brings them back', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Filter' }).click();
    const filter = page.getByRole('dialog');
    await filter.getByRole('checkbox', { name: 'CSV' }).click();
    await expect(filter.getByRole('checkbox', { name: 'CSV' })).toBeChecked();
    await expect(findNames(page)).toHaveText([
      operations,
      'Clinic owners, north west',
      'Trade show contacts',
    ]);
    await filter.getByRole('checkbox', { name: 'Paused' }).click();
    await expect(findNames(page)).toHaveText(['Clinic owners, north west']);
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '2 filters' })).toBeFocused();

    await page.reload();
    await expect(findNames(page)).toHaveText(['Clinic owners, north west']);
    await page.goBack();
    await expect(page.getByRole('button', { name: '1 filter' })).toBeVisible();
    await expect(findNames(page)).toHaveCount(3);
  });

  test('searches while somebody types, without a step in the history for each letter', async ({
    page,
  }) => {
    const search = page.getByRole('searchbox', { name: 'Search lists' });
    await search.pressSequentially('buyers', { delay: 40 });
    await expect(findNames(page)).toHaveText(['Freight buyers']);
    await expect(page).toHaveURL('/lists?q=buyers');
    await search.fill('nobody has this name');

    await expect(page.getByText('No lists match.')).toBeVisible();
    await expect(findRows(page)).toHaveCount(1);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Clear search and filters' }).click();
    await expect(findNames(page)).toHaveText(names);
    await expect(search).toHaveValue('');
  });

  test('follows a run while the page is open', async ({ page }) => {
    await page.route('**/lists/live*', async (route) => {
      const loaded = listPageSchema.parse(await (await route.fetch()).json());
      await route.fulfill({
        json: {
          ...loaded,
          lists: loaded.lists.map((list) =>
            list.activity.state === 'running'
              ? { ...list, activity: { state: 'running', done: 14, total: 120 } }
              : list,
          ),
        },
      });
    });

    await expect(findRows(page).nth(1)).toContainText('Running, 14 of 120', { timeout: 10_000 });
  });

  test('opens a list from anywhere in its row', async ({ page }) => {
    await findRows(page)
      .nth(3)
      .click({ position: { x: 600, y: 12 } });

    await expect(page.getByRole('heading', { level: 1, name: 'Freight buyers' })).toBeVisible();
  });

  test('shows the lists as rows on a phone, with a menu for new ones', async ({ page }) => {
    await page.setViewportSize(phone);
    const rows = page.getByRole('list', { name: 'Lists' }).getByRole('listitem');
    await expect(rows).toHaveText([
      `${operations}120 leads, 13 emails foundRunning, 13 of 120`,
      'Clinic owners, north west120 leads, 4 emails foundPaused, 4 of 120',
      'Freight buyers40 leads, 6 emails foundEnded, 10 of 40',
      'Trade show contacts8 leads, 7 emails foundFinished',
      'Food producers, DACH210 leadsNot run',
      'Verified emails, every list30 leads, live',
      'No email, call first41 leads, live',
    ]);
    await expect(page.getByRole('searchbox')).toBeHidden();
    await page.getByRole('button', { name: 'Search and filter' }).click();
    await expect(page.getByRole('searchbox')).toBeFocused();
    await page.keyboard.type('trade');
    await expect(rows).toHaveCount(1);
    await expectAccessible(page);

    await page.getByRole('button', { name: 'New list' }).click();
    await expect(page.getByRole('menuitem')).toHaveText([
      'Search for people',
      'Search for companies',
      'Import a CSV',
    ]);
    expect(await page.getByRole('menuitem').first().getAttribute('href')).toBe('/lists/new');
    await page.getByRole('menuitem', { name: 'Import a CSV' }).click();
    await expect(page.getByRole('dialog', { name: 'Import a CSV' })).toBeVisible();

    await page.goto('/lists');
    await page.getByRole('button', { name: 'New list' }).click();
    await page.getByRole('menuitem', { name: 'Search for companies' }).click();
    await expect(page.getByRole('radio', { name: 'Companies' })).toBeChecked();
  });
});

test('renames and deletes a list from its menu', async ({ page, prepare }) => {
  const { tradeShow } = await prepare.fill();
  await page.goto(`/lists/${tradeShow}`);
  const actions = page.getByRole('button', { name: 'List actions' });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Rename list' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename list' });
  const name = rename.getByRole('textbox', { name: 'List name' });
  await expect(name).toBeFocused();
  await name.fill(' ');
  await name.press('Enter');
  await expect(rename.getByText('Enter a list name.')).toBeVisible();
  await expect(name).toBeFocused();
  await expectAccessible(page);
  await name.fill('Fair contacts');
  await name.press('Enter');
  await expect(rename).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Fair contacts' })).toBeVisible();

  await actions.click();
  await page.getByRole('menuitem', { name: 'Delete list' }).click();
  const remove = page.getByRole('dialog', { name: 'Delete Fair contacts?' });
  await expect(remove.getByRole('heading')).toBeFocused();
  await expect(remove).toContainText(
    'Its 8 leads go with it, and leave any live list they are in.',
  );
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(actions).toBeFocused();

  await actions.click();
  await page.getByRole('menuitem', { name: 'Delete list' }).click();
  await remove.getByRole('button', { name: 'Delete list' }).click();
  await expect(page).toHaveURL('/lists');
  await expect(page.getByText('6 lists')).toBeVisible();
  await expect(findNames(page).filter({ hasText: 'Fair contacts' })).toHaveCount(0);
  expect((await page.goto(`/lists/${tradeShow}`))?.status()).toBe(404);
});
