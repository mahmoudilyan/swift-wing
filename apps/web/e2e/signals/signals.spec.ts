import { createOptions, emptyFeed } from '../../tests/signal-example.ts';
import { findOverflow } from '../find-overflow.ts';
import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { expect, expectAccessible, phone, test } from '../leads/open-leads.ts';
import { answerSignals, hitId, now, oneList, signalId } from './example-signals.ts';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

test('a signal opens its story by keyboard, and Escape goes back to its row', async ({
  open,
  page,
}) => {
  await open(answerSignals(), '/signals?view=form');
  await page.getByRole('link', { name: 'Merrow Textiles' }).press('Enter');
  const panel = page.getByRole('complementary', { name: 'Osprey Tile' });
  await expect(panel.getByRole('heading', { name: 'Osprey Tile' })).toBeFocused();
  await expect(page).toHaveURL(`/signals/hits/${hitId}?view=form`);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL('/signals?view=form');
  await expect(page.getByRole('link', { name: 'Merrow Textiles' })).toBeFocused();
});

test('the filter menu and the search ask the server', async ({ open, page }) => {
  await open(answerSignals(), '/signals');
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('checkbox', { name: 'Failed' }).click();
  await expect(page).toHaveURL(/view=failed/u);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await page.getByRole('searchbox', { name: 'Search companies' }).fill('شركة');
  await expect(page).toHaveURL(/q=/u);
  const queries = (await readRequests('GET /signals')).map(
    ({ query }) => new URLSearchParams(query),
  );
  expect(queries.at(-1)?.get('q')).toBe('شركة');
  expect(queries.at(-1)?.get('view')).toBe('failed');
});

test('a feed that was empty fills itself', async ({ open, page }) => {
  await page.clock.install({ time: now });
  await open(answerSignals({ 'GET /signals': { body: emptyFeed } }), '/signals');
  await expect(page.getByText('Nothing has happened yet')).toBeVisible();
  await changeAnswers(answerSignals());
  await page.clock.runFor(31_000);
  await expect(page.getByRole('link', { name: 'Merrow Textiles' })).toBeVisible();
});

test('the wrong company is marked after a question', async ({ open, page }) => {
  await open(
    answerSignals({ [`POST /signals/hits/${hitId}/wrong`]: { body: {} } }),
    `/signals/hits/${hitId}`,
  );
  await page.getByRole('button', { name: 'Wrong company' }).click();
  const dialog = page.getByRole('dialog', { name: 'Is this the wrong company?' });
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Mark as wrong' }).click();
  await expect(dialog).toBeHidden();
  expect(await readRequests(`POST /signals/hits/${hitId}/wrong`)).toHaveLength(1);
});

test('a page signal is made once, and the page says so', async ({ open, page }) => {
  await open(answerSignals(), '/signals/new');
  await page.getByRole('link', { name: 'Visits a page' }).click();
  await expect(page.getByText('8 companies in 30 days')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Post to Slack' }).check();
  await page.getByRole('main').getByRole('button', { name: 'Start tracking' }).click();
  await expect(page.getByText('Choose a channel.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Slack channel' })).toBeFocused();
  await expect(page.getByRole('option', { name: '#sales' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('option', { name: '#sales' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Start tracking' }).dblclick();
  await expect(page).toHaveURL('/signals/tracked');
  await expect(page.getByText('Swiftwing is watching for it')).toBeVisible();
  await expectAccessible(page);
  const made = await readRequests('POST /signals');
  expect(made).toHaveLength(1);
  expect(made[0]?.body).toMatchObject({
    name: 'Pricing page, twice in 7 days',
    actions: [{ type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } }],
  });
});

test('customers in HubSpot are left out by keyboard', async ({ open, page }) => {
  const { accounts } = createOptions();
  const hubspot = { ...accounts.hubspot, state: 'connected', readsCompanies: true } as const;
  const options = createOptions({ lists: oneList, accounts: { ...accounts, hubspot } });
  await open(answerSignals({ 'GET /signals/options': { body: options } }), '/signals/new');
  await page.getByRole('link', { name: 'Visits a page' }).press('Enter');
  const choice = page.getByRole('checkbox', { name: 'Customers in HubSpot' });
  await expect(choice).toHaveAccessibleDescription(/lifecycle stage Customer/u);
  await choice.press('Space');
  await expect(page.getByText('They are still in this count.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('main').getByRole('button', { name: 'Start tracking' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  const made = await readRequests('POST /signals');
  expect(made[0]?.body).toMatchObject({ leaveOutCustomers: true });
});

test('a meeting signal is made for bookings and cancellations', async ({ open, page }) => {
  await open(answerSignals(), '/signals/new');
  await page.getByRole('link', { name: 'Books or cancels a meeting' }).press('Enter');
  await expect(page.getByRole('combobox', { name: 'Website' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'What happened to the meeting' }).click();
  await page.getByRole('option', { name: 'Booked or cancelled' }).click();
  await expectAccessible(page);
  await page.getByRole('main').getByRole('button', { name: 'Start tracking' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  const made = await readRequests('POST /signals');
  expect(made[0]?.body).toMatchObject({ settings: { kind: 'meeting', change: 'any' } });
});

test('a refused switch goes back and says why', async ({ open, page }) => {
  await open(
    answerSignals({
      [`POST /signals/${signalId}/switch`]: {
        status: 409,
        body: { error: 'The website of this signal was deleted.' },
      },
    }),
    '/signals/tracked',
  );
  const control = page.getByRole('switch', { name: 'Pricing page, twice in 7 days in use' });
  await control.press('Space');
  await expect(page.getByRole('alert')).toContainText('The website of this signal was deleted.');
  await expect(control).toBeChecked();
});

test('a phone reaches both views and a new signal', async ({ open, page }) => {
  await page.setViewportSize(phone);
  await open(answerSignals(), '/signals');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Signals' })).toBeVisible();
  await page.getByRole('button', { name: 'Search and filter' }).click();
  await expectAccessible(page);
  await page.getByText('What you track').click();
  await expect(page).toHaveURL('/signals/tracked');
  await page.getByRole('main').getByRole('link', { name: 'New signal' }).click();
  await expect(page.getByRole('heading', { name: 'New signal' })).toBeVisible();
});

test('text at twice its size does not scroll sideways', async ({ open, page }) => {
  await page.setViewportSize({ width: 720, height: 450 });
  for (const address of ['/signals', '/signals/tracked', '/signals/new', '/signals/new/page']) {
    await open(answerSignals(), address);
    expect(await findOverflow(page)).toBe(0);
  }
});

test('a server that does not answer shows the way to try again', async ({ open, page }) => {
  await open(
    answerSignals({ 'GET /signals': { status: 500, body: { error: 'Something went wrong.' } } }),
    '/signals',
  );
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button').first()).toBeVisible();
  await expectAccessible(page);
});
