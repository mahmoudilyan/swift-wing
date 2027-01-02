import type { Page } from '@playwright/test';
import { findWcagViolations } from '../wcag-violations.ts';
import { expect, findRow, phone, test, wide } from './open-ads.ts';

const notice = /^Our privacy notice says that we share contact details/;

test('every audience shows what each platform matched', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  await openScenario({ hasAudiences: true });
  await page.goto('/ads');

  await expect(page.getByText('6 on 3 platforms')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ad audiences' }).getByRole('row')).toHaveText([
    'AudienceSent toFrom listLeadsMatchedStatusLast sync',
    'Food producers, DACHLinkedInFood producers, DACH2,1001,596, 76%Up to date5 minutes ago',
    'Freight buyersLinkedInFreight buyers400312, 78%Up to date1 hour ago',
    'Freight buyersMetaFreight buyers400About 68, 17%Up to date1 hour ago',
    'Verified contactsMetaVerified emails, every list338About 150, 42%Up to date5 minutes ago',
    'Verified contactsGoogle AdsVerified emails, every list338Matching, up to 2 daysJust now',
    'Operations leadersLinkedInOperations leaders, spring outbound12094, 78%Too small, needs 3001 hour ago',
  ]);

  await page.getByRole('searchbox', { name: 'Search audiences' }).fill('freight');
  await expect(page).toHaveURL('/ads?q=freight');
  await expect(findRow(page, /Freight/)).toHaveCount(2);
  await expect(findRow(page, /Verified/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Filter' }).press('Enter');
  await page.getByRole('checkbox', { name: 'Meta' }).press('Space');
  await expect(findRow(page, /Freight/)).toHaveCount(1);
  expect(await findWcagViolations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Filter/ })).toBeFocused();
  await page.getByRole('searchbox', { name: 'Search audiences' }).fill('nobody');
  await page.getByRole('button', { name: 'Show all audiences' }).click();
  await expect(page).toHaveURL('/ads');

  await page.getByRole('link', { name: 'Freight buyers, Meta' }).press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Freight buyers' })).toBeVisible();
});

async function chooseList(page: Page, name: string) {
  await page.getByRole('combobox', { name: 'List' }).fill(name.slice(0, 6));
  await page.getByRole('option', { name }).click();
}

test('an audience is made after its estimate and its checks', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  await openScenario({ hasAudiences: true, accounts: ['linkedin', 'meta', 'google_ads'] });
  await page.goto('/ads');
  await page.getByRole('main').getByRole('link', { name: 'New audience' }).click();
  await expect(page.getByRole('heading', { name: 'No list yet' })).toBeVisible();

  await page.getByRole('button', { name: 'Create audience' }).press('Enter');
  await expect(page.getByRole('combobox', { name: 'List' })).toBeFocused();
  await expect(page.getByText('Choose a list.')).toBeVisible();
  await expect(page.getByText('Give the audience a name.')).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);

  await chooseList(page, 'Food producers, DACH');
  await expect(page.getByRole('heading', { name: 'Nobody yet' })).toBeVisible();
  await page.getByRole('checkbox', { name: notice }).press('Space');
  await expect(page.getByRole('heading', { name: 'Up to 2,100 people' })).toBeVisible();
  await expect(
    page.getByText('Up to 2,100 of 2,100, about 1,600 matched', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Nobody, there are no emails', { exact: true })).toHaveCount(2);
  await expect(page.getByText('2,100 leads have them')).toBeVisible();
  const leftOut = page.getByRole('list', {
    name: '2,100 leads are left out at Meta and Google Ads',
  });
  await expect(leftOut.getByRole('listitem')).toHaveText(['United States 2,100 No email or phone']);
  await expect(page.getByRole('link', { name: /Find .*emails/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: notice }).press('Space');
  const name = page.getByRole('textbox', { name: 'Audience name' });
  await expect(name).toHaveValue('Food producers, DACH 2');

  await page.getByRole('checkbox', { name: 'Meta' }).press('Space');
  await page.getByRole('checkbox', { name: 'Google Ads' }).press('Space');
  await expect(page.getByText('Nobody, there are no emails')).toHaveCount(0);
  await page.getByRole('checkbox', { name: notice }).press('Space');
  await expect(page.getByRole('checkbox', { name: notice })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Meta' }).press('Space');
  await expect(page.getByRole('checkbox', { name: notice })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Meta' }).press('Space');
  await page.getByRole('checkbox', { name: notice }).press('Space');

  await name.fill('freight BUYERS');
  await page.getByRole('button', { name: 'Create audience' }).click();
  await expect(name).toBeFocused();
  await expect(page.getByText('You already have an audience with this name.')).toBeVisible();
  await name.fill('Spring launch');
  await name.press('Enter');

  await expect(page).toHaveURL('/ads');
  await expect(page.getByRole('status').filter({ hasText: 'Spring launch was made' })).toHaveCount(
    1,
  );
  await expect(findRow(page, /^Spring launch.*LinkedIn.*Sending people$/)).toBeVisible();
});

test('leaving a changed form asks first', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  await openScenario({ accounts: ['linkedin'] });
  await page.goto('/ads/new');
  await page.getByRole('main').getByRole('link', { name: 'Discard' }).click();
  await expect(page).toHaveURL('/ads');

  await page.goto('/ads/new');
  await page.getByRole('textbox', { name: 'Audience name' }).fill('Spring launch');
  const discard = page.getByRole('main').getByRole('link', { name: 'Discard' });
  await discard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Leave without making this audience?' });
  await expect(dialog).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Stay' }).press('Enter');
  await expect(page.getByRole('textbox', { name: 'Audience name' })).toHaveValue('Spring launch');
  await discard.press('Enter');
  await dialog.getByRole('button', { name: 'Leave' }).press('Enter');
  await expect(page).toHaveURL('/ads');
});

test('a count that fails can be asked for again', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  const { listIds } = await openScenario({ accounts: ['linkedin'] });
  await page.route('**/ads/estimate.data*', (route) => route.abort());
  await page.goto(`/ads/new?list=${listIds['Freight buyers']}`);
  await expect(page.getByRole('alert')).toHaveText('We could not count these leads. Try again.');
  await page.unroute('**/ads/estimate.data*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: '400 leads are left out' })).toBeVisible();
});

test('one audience shows its history and can be paused', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({ hasAudiences: true });
  const address = `/ads/${audienceIds['Freight buyers']}`;
  await page.goto(address);

  await expect(page.getByText('About 68, 17%')).toBeVisible();
  await expect(page.getByRole('link', { name: /Find .*emails/ })).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'No leads are left out at LinkedIn' }),
  ).toBeVisible();
  const leftOut = page.getByRole('list', { name: '242 leads are left out at Meta' });
  await expect(leftOut.getByRole('listitem')).toHaveText(['United States 242 No email or phone']);
  await expect(page.getByText(/^Last sync: (Today|Yesterday), \d\d:\d\d$/)).toHaveCount(2);
  const syncs = page.getByRole('region', { name: 'Syncs' }).getByRole('row');
  await expect(syncs).toHaveCount(7);
  await expect(syncs.nth(2)).toHaveText(/Meta51242Up to date$/);
  await expect(syncs.nth(3)).toHaveText(/LinkedIn009Nothing had changed$/);
  await expect(syncs.nth(6)).toHaveText(/Meta1540246Audience made$/);
  const facts = page.getByRole('complementary', { name: 'Settings' });
  await expect(facts).toContainText('Made by Ines Falk');
  await expect(facts).toContainText('Email, name and company');
  await expect(facts.getByText(/^Every day at 1[78]:40$/)).toBeVisible();

  await page.getByRole('button', { name: 'Pause sync' }).press('Enter');
  await expect(page.getByText('The sync is paused')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  await expect(leftOut).toBeVisible();
  await page.getByRole('button', { name: 'Resume sync' }).press('Enter');
  await expect(page.getByText('The sync is paused')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Syncing' })).toBeVisible();
  await expect(page.getByText('We could not change the audience.')).toHaveCount(0);
});

test('a phone keeps every action of an audience', async ({ page, openScenario }) => {
  await page.setViewportSize(phone);
  const { audienceIds } = await openScenario({ hasAudiences: true });
  await page.goto('/ads');
  await expect(page.getByText('LinkedIn, 1,596 of 2,100 matched')).toBeVisible();
  await expect(page.getByText('Google Ads, 338 leads')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Connect ad account' })).toBeVisible();
  const add = page.getByRole('link', { name: 'New audience' });
  expect(await add.boundingBox()).toMatchObject({ width: 48, height: 48 });

  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await expect(page.getByRole('list', { name: 'Syncs' }).getByRole('listitem')).toHaveCount(6);
  await expect(page.getByText('Meta, 5 added, 1 removed, 242 left out')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause sync' })).toBeVisible();
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByRole('button', { name: 'Syncing' })).toBeVisible();
});

test('settings show who confirmed, and ask again only for something new', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({ hasAudiences: true });
  const address = `/ads/${audienceIds['Freight buyers']}`;
  await page.goto(address);
  await page.getByRole('link', { name: 'Change settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Audience settings' })).toBeVisible();
  await expect(page.getByText(/^Confirmed by Ines Falk, /)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: notice })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Meta' }).press('Space');
  await expect(page.getByText("Meta's audience is deleted when you save.")).toBeVisible();
  await page.getByRole('checkbox', { name: 'Phone' }).press('Space');
  await expect(page.getByText("LinkedIn can't match by phone.")).toBeVisible();
  await expect(page.getByText(/^Confirmed by Ines Falk, /)).toBeVisible();
  await page.getByRole('checkbox', { name: 'Meta' }).press('Space');
  await expect(page.getByText('Confirm again. New: phone.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: notice })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: notice })).toHaveAccessibleDescription(
    '158 people in the United States are left out until you tick this. Anybody who was sent before stays as they are.',
  );
  await page.getByRole('checkbox', { name: notice }).press('Space');
  await page.getByRole('checkbox', { name: 'Meta' }).press('Space');
  await page.getByRole('textbox', { name: 'Audience name' }).fill('Freight buyers, EMEA');
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(page).toHaveURL(address);
  await expect(page.getByRole('heading', { level: 1, name: 'Freight buyers, EMEA' })).toBeVisible();
  await expect(page.getByText('Email, phone, name and company')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Settings' }).getByText('Meta')).toHaveCount(
    0,
  );
});

test('a signed-out platform says who still has to leave, and how to stop the ads', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({
    hasAudiences: true,
    changes: ['meta_signed_out', 'paused', 'people_to_take_out'],
  });
  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await expect(
    page.getByText(
      '3 people still have to be taken out at Meta. Sign in again, and we take them out first. Until then, pause the ads that use this audience in Meta Ads Manager.',
    ),
  ).toBeVisible();
  await expect(
    page.getByText('It adds nobody, and still takes out people who may not be sent any more.'),
  ).toBeVisible();

  await page.goto(`/ads/${audienceIds['Verified contacts']}`);
  await expect(page.getByText('Meta signed you out')).toBeVisible();
  await expect(page.getByText(/still have to be taken out/)).toHaveCount(0);
});

test('a paused audience says why a platform still has people who should be out', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({
    hasAudiences: true,
    changes: ['paused', 'people_to_take_out', 'removals_refused'],
  });
  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await expect(page.getByText('Meta refused access')).toBeVisible();
  await expect(
    page.getByText(
      '3 people still have to be taken out at Meta. We keep trying. Until then, pause the ads that use this audience in Meta Ads Manager.',
    ),
  ).toBeVisible();

  await page.goto(`/ads/${audienceIds['Verified contacts']}`);
  await expect(page.getByText('The sync is paused')).toBeVisible();
  await expect(page.getByText('Meta refused access')).toHaveCount(0);
});

test('an audience is deleted after saying what stops', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({ hasAudiences: true, changes: ['meta_signed_out'] });
  await page.goto(`/ads/${audienceIds['Freight buyers']}/settings`);
  await page.getByRole('button', { name: 'Delete audience' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Freight buyers?' });
  await expect(dialog).toContainText('Swiftwing deletes it on LinkedIn too.');
  await expect(dialog).toContainText('Meta is signed out, so its audience stays there.');
  expect(await findWcagViolations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Delete audience' }).click();
  await expect(page).toHaveURL('/ads');
  await expect(findRow(page, /Freight/)).toHaveCount(0);
  await expect(page.getByText('4 on 3 platforms')).toBeVisible();
});

test('an audience that is being deleted is not loaded again when its count comes back', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({ hasAudiences: true });
  const address = `/ads/${audienceIds['Freight buyers']}/settings`;
  const { promise: isDeleted, resolve: count } = Promise.withResolvers<undefined>();
  await page.route(/\/ads\/estimate\.data/, async (route) => {
    await isDeleted;
    await route.continue();
  });
  const reloads: string[] = [];
  await page.route(new RegExp(`${address}\\.data`), async (route) => {
    if (route.request().method() !== 'POST') {
      reloads.push(route.request().url());
      await route.continue();
      return;
    }
    const response = await route.fetch({ maxRedirects: 0 });
    count(undefined);
    await expect(page.getByText('We could not count these leads. Try again.')).toBeAttached();
    await route.fulfill({ response });
  });
  await page.goto(address);
  await page.getByRole('button', { name: 'Delete audience' }).click();
  await page
    .getByRole('dialog', { name: 'Delete Freight buyers?' })
    .getByRole('button', { name: 'Delete audience' })
    .click();
  await expect(page).toHaveURL('/ads');
  expect(reloads).toEqual([]);
  await expect(findRow(page, /Freight/)).toHaveCount(0);
  await expect(page.getByText('4 on 3 platforms')).toBeVisible();
});

const problems = [
  { change: 'account_closed', audience: 'Food producers, DACH', title: 'Account is closed' },
  {
    change: 'terms_not_accepted',
    audience: 'Verified contacts',
    title: "Meta's terms aren't accepted",
    link: "Open Meta's terms",
  },
  {
    change: 'google_not_eligible',
    audience: 'Verified contacts',
    title: "Google doesn't allow it yet",
    link: "Open Google's requirements",
  },
  { change: 'no_answer', audience: 'Food producers, DACH', title: 'No answer from LinkedIn' },
  { change: 'sample_data', audience: 'Food producers, DACH', title: 'Sample data, not sent' },
  { change: 'list_deleted', audience: 'Freight buyers', title: 'List deleted' },
];

for (const { audience, change, link, title } of problems) {
  test(`"${title}" is said in the table and on the page`, async ({ page, openScenario }) => {
    await page.setViewportSize(wide);
    const { audienceIds } = await openScenario({ hasAudiences: true, changes: [change] });
    await page.goto('/ads');
    await expect(findRow(page, new RegExp(`^${audience}.*${title}`)).first()).toBeVisible();
    await page.goto(`/ads/${audienceIds[audience]}`);
    if (change !== 'list_deleted') {
      await expect(page.getByText(title).first()).toBeVisible();
    } else {
      await expect(page.getByRole('button', { name: 'Sync now' })).toBeDisabled();
    }
    if (link !== undefined) {
      await expect(page.getByRole('link', { name: link })).toBeVisible();
    }
    expect(await findWcagViolations(page)).toEqual([]);
  });
}

test('a sync shows how far it is', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({ hasAudiences: true, changes: ['sending'] });
  await page.goto(`/ads/${audienceIds['Food producers, DACH']}`);
  await expect(page.getByText('Sending, 1,200 of 2,100').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Syncing' })).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
});

test('an audience used by an ad can be deleted again', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({ hasAudiences: true, changes: ['in_use'] });
  await page.goto(`/ads/${audienceIds['Food producers, DACH']}`);
  await expect(
    page.getByText('LinkedIn is using this in an ad. Stop the ad there, then delete it again.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync now' })).toHaveCount(0);
  expect(await findWcagViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Delete again' }).click();
  await expect(page).toHaveURL('/ads');
  await expect(findRow(page, /Food producers/)).toHaveCount(0);
});

test('a platform that kept its audience is unticked and can be asked again', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { audienceIds } = await openScenario({ hasAudiences: true, changes: ['platform_in_use'] });
  const address = `/ads/${audienceIds['Freight buyers']}`;
  await page.goto(`${address}/settings`);
  await expect(page.getByRole('checkbox', { name: 'LinkedIn' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Meta' })).not.toBeChecked();

  await page.goto(address);
  const inUse = page.getByText(
    'Meta is using this in an ad. Stop the ad there, then delete it again.',
  );
  await expect(inUse).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Delete again' }).click();
  await expect(inUse).toHaveCount(0);
  await expect(page).toHaveURL(address);
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeVisible();
});

test('an unknown audience is not found', async ({ page, openScenario }) => {
  await openScenario({ accounts: [] });
  for (const id of ['7f0f6f5e-8f3a-4c39-9f5b-0f5f0f0f0f0f', 'nothing']) {
    const response = await page.goto(`/ads/${id}`);
    expect(response?.status()).toBe(404);
  }
});
