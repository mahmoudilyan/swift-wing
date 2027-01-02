import type { Page } from '@playwright/test';
import { findOverflow } from '../find-overflow.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { expect, findRow, phone, test, wide } from './open-ads.ts';

const agreement = (platforms: string) =>
  `They gave us these details themselves and agreed to ads on ${platforms}. It was their choice, not a condition.`;
const notice = /^Our privacy notice says that we share contact details/;
const title = 'Some people need your confirmation';

function findTick(page: Page, name: RegExp | string) {
  return page.getByRole('checkbox', { name });
}

function findNews(page: Page) {
  return page.getByRole('group', { name: 'Permission' }).locator('[role="status"]');
}

test('an audience is made with both ticks, and a new platform asks again', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { listIds } = await openScenario({
    accounts: ['linkedin', 'meta'],
    changes: ['many_answers'],
  });
  await page.goto(`/ads/new?list=${listIds['Fair visitors']}`);
  await expect(findTick(page, agreement('Meta and LinkedIn'))).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'LinkedIn', exact: true }).press('Space');
  await expect(page.getByRole('heading', { name: 'Nobody yet' })).toBeVisible();

  const answers = page.getByRole('region', { name: 'How they agreed' });
  await expect(answers.getByRole('listitem')).toHaveCount(5);
  await page.getByRole('button', { name: 'and 3 more' }).press('Enter');
  await expect(answers.getByRole('listitem')).toHaveCount(8);
  await expect(answers).toContainText(/Tick box in our plugin, \d+ people/);
  await expect(findTick(page, agreement('Meta'))).toHaveAccessibleDescription(
    '200 people are left out until you tick this.',
  );
  await expect(findTick(page, notice)).toHaveAccessibleDescription(
    '200 people in the United States are left out until you tick this.',
  );
  const counts: string[] = [];
  page.on('request', (request) => {
    counts.push(...(request.url().includes('/ads/estimate') ? [request.url()] : []));
  });
  const groups = page.getByRole('list', { name: /left out/ }).getByRole('listitem');
  await expect(groups).toHaveText([
    'Germany 200 Needs your confirmation',
    'United States 200 Needs your confirmation',
  ]);
  await findTick(page, agreement('Meta')).press('Space');
  await expect(page.getByRole('heading', { name: 'Up to 200 people' })).toBeVisible();
  await expect(groups).toHaveText(['United States 200 Needs your confirmation']);
  await findTick(page, notice).press('Space');
  await expect(page.getByRole('heading', { name: 'Up to 400 people' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No leads are left out' })).toBeVisible();
  expect(counts).toEqual([]);
  await expect(findTick(page, notice)).toBeChecked();
  await expect(page.getByText(/are left out until you tick this/)).toHaveCount(0);
  expect(await findWcagViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Create audience' }).click();
  await expect(page).toHaveURL('/ads');
  await findRow(page, /^Fair visitors/)
    .getByRole('link', { name: 'Fair visitors' })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fair visitors' })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);

  await page.getByRole('link', { name: 'Change settings' }).click();
  await expect(page.getByText(/^Confirmed by Ines Falk, /)).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'LinkedIn', exact: true }).press('Space');
  await expect(findNews(page)).toHaveText('Confirm again. New: LinkedIn.');
  await expect(findTick(page, agreement('Meta and LinkedIn'))).toHaveAccessibleDescription(
    '200 people are left out at LinkedIn until you tick this. Anybody who was sent before stays as they are.',
  );
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(page.getByText(title)).toBeVisible();
  await expect(
    page.getByText('Your last confirmation does not cover every platform', { exact: false }),
  ).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await page.getByRole('link', { name: 'Confirm' }).press('Enter');
  await expect(page.getByRole('group', { name: 'Permission' })).toBeFocused();
  await expect(findNews(page)).toHaveText('Confirm again. New: LinkedIn.');
  await findTick(page, agreement('Meta and LinkedIn')).press('Space');
  await findTick(page, notice).press('Space');
  await expect(findNews(page)).toBeEmpty();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fair visitors' })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});

test('a paused audience says first that it is paused, then who needs a confirmation', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(phone);
  const { audienceIds } = await openScenario({
    hasAudiences: true,
    changes: ['not_confirmed', 'paused'],
  });
  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await expect(
    page.getByText(
      '400 people are left out at Meta and 400 people at LinkedIn until you confirm them.',
    ),
  ).toBeVisible();
  const words = await page.getByRole('main').innerText();
  expect(words.indexOf('The sync is paused')).toBeLessThan(words.indexOf(title));
  expect(words).toContain('The sync is paused');

  await page.getByRole('link', { name: 'Confirm' }).click();
  await findTick(page, notice).press('Space');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('The sync is paused')).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});

test('a changed choice empties the ticks of a new audience and says why', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(phone);
  const { listIds } = await openScenario({ accounts: ['linkedin', 'meta'] });
  await page.goto(`/ads/new?list=${listIds['Freight buyers']}`);
  await expect(findTick(page, notice)).not.toBeChecked();
  const linkedin = page.getByRole('checkbox', { name: 'LinkedIn', exact: true });
  await linkedin.press('Space');
  await findTick(page, notice).press('Space');
  await expect(findTick(page, notice)).toBeChecked();
  await expect(findNews(page)).toBeEmpty();
  const create = page.getByRole('button', { name: 'Create audience' });
  await expect(create).not.toHaveAccessibleDescription(/./);

  await linkedin.press('Space');
  await expect(findNews(page)).toHaveText('You added LinkedIn. Please tick again.');
  await expect(linkedin).toBeFocused();
  await expect(findTick(page, notice)).not.toBeChecked();
  await expect(create).toHaveAccessibleDescription(
    /^\d+ people still need a tick under Permission\. Nothing new is sent for them without it\.$/,
  );
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 2400 });
    expect(await findOverflow(page), `${width} px`).toBe(0);
    expect(await findWcagViolations(page), `${width} px`).toEqual([]);
  }
});

test('an audience saved before its leads were counted says what is missing', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { listIds } = await openScenario({ accounts: ['linkedin', 'meta'] });
  const held = Promise.withResolvers<true>();
  await page.route(/\/ads\/estimate/, async (route) => {
    await held.promise;
    await route.abort();
  });
  await page.goto(`/ads/new?list=${listIds['Freight buyers']}`);
  const create = page.getByRole('button', { name: 'Create audience' });
  await expect(create).toHaveAccessibleDescription(/^The leads are not counted yet\./);
  await create.click();
  await expect(page).toHaveURL('/ads');
  held.resolve(true);

  await findRow(page, /Freight buyers/)
    .getByRole('link', { name: 'Freight buyers' })
    .first()
    .click();
  await expect(page.getByText('The leads are not counted yet', { exact: true })).toBeVisible();
  await expect(
    page.getByText('After the first sync, this page says if anybody needs your confirmation.'),
  ).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Confirm' })).toHaveCount(0);
});

test('the page asks for no confirmation that changes nothing', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  const deleted = await openScenario({
    hasAudiences: true,
    changes: ['not_confirmed', 'list_deleted', 'workflow_fills'],
  });
  await page.goto(`/ads/${deleted.audienceIds['Freight buyers']}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Freight buyers' })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await page.getByRole('link', { name: 'Change settings' }).click();
  await expect(page.getByText('The list was deleted, so nobody new is sent.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Work email' })).toBeVisible();
  await expect(findTick(page, notice)).toHaveCount(0);
  await expect(findTick(page, /^They gave us these details/)).toHaveCount(0);
  await expect(
    page.getByText(/left out|still need|not counted|Up to|have them|to match\./),
  ).toHaveCount(0);
  const save = page.getByRole('button', { name: 'Save changes' });
  await expect(save).not.toHaveAccessibleDescription(/./);
  expect(await findWcagViolations(page)).toEqual([]);
  await save.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Freight buyers' })).toBeVisible();

  const { audienceIds, listIds } = await openScenario({
    hasAudiences: true,
    changes: ['other_answers'],
  });
  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await expect(page.getByText("Some answers can't be confirmed")).toBeVisible();
  await expect(
    page.getByText(
      'Nothing new is sent for 3 people with other answers who are already at Meta and 3 people with other answers who are already at LinkedIn. 20 people with other answers are left out at Meta and 20 people at LinkedIn, because',
      { exact: false },
    ),
  ).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  expect(await findWcagViolations(page)).toEqual([]);
  await page.getByRole('link', { name: 'Open the list' }).click();
  await expect(page).toHaveURL(`/lists/${listIds['Freight buyers']}`);
});

test('very long answers never scroll sideways, also when all of them are open', async ({
  page,
  openScenario,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 640 });
  const { listIds } = await openScenario({ changes: ['many_answers'] });
  await page.goto(`/ads/new?list=${listIds['Fair visitors']}`);
  await page.getByRole('button', { name: 'and 3 more' }).click();
  await expect(page.getByText('x'.repeat(300))).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 2400 });
    expect(await findOverflow(page), `${width} px`).toBe(0);
    expect(await findWcagViolations(page), `${width} px`).toEqual([]);
  }
});
