import type { PlatformConnection } from '@swift-wing/shared';
import {
  exampleNow,
  freshIntegrations,
  usedIntegrations,
} from '../../tests/integration-example.ts';
import type { Answers } from '../leads/example-api.ts';
import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { answerShell } from '../leads/example-lists.ts';
import { expect, expectAccessible, phone, test, wide } from '../leads/open-leads.ts';

const address = '/settings/integrations';
const wholePage = 1800;
const sizes = [
  wide,
  { width: 768, height: 1024 },
  { ...phone, height: wholePage },
  { width: 320, height: wholePage },
];

function answerIntegrations({ accounts, ...integrations }: typeof usedIntegrations): Answers {
  return {
    ...answerShell(),
    'GET /connections': { body: { platforms: accounts } },
    'GET /integrations': { body: integrations },
  };
}

const asMember = { ...usedIntegrations, isAdmin: false };
const noWebhooks = { ...freshIntegrations, webhook: { setUp: false, addressCount: 0 } };

for (const { loaded, name, place, shows } of [
  { name: 'nothing connected', loaded: freshIntegrations, place: '', shows: 'Ad platforms' },
  {
    name: 'whose meetings Calendly covers before it is connected',
    loaded: freshIntegrations,
    place: '',
    shows: 'the meetings of everybody in your organization',
  },
  { name: 'some in use', loaded: usedIntegrations, place: '', shows: 'Slack signed you out' },
  { name: 'webhooks not set up', loaded: noWebhooks, place: '', shows: 'Anything else' },
  { name: 'HubSpot', loaded: usedIntegrations, place: '/hubspot', shows: 'What Swiftwing can do' },
  {
    name: 'LinkedIn as a member',
    loaded: asMember,
    place: '/linkedin',
    shows: 'Only an admin of this workspace can disconnect it or change the account.',
  },
  { name: 'Slack signed out', loaded: usedIntegrations, place: '/slack', shows: 'Used by' },
  {
    name: 'Calendly',
    loaded: usedIntegrations,
    place: '/calendly',
    shows: 'It changes nothing in Calendly',
  },
  { name: 'webhooks', loaded: usedIntegrations, place: '/webhooks', shows: 'What arrives' },
  { name: 'a guide', loaded: usedIntegrations, place: '/zapier', shows: 'How to set it up' },
]) {
  test(`integrations, ${name}: no WCAG 2.2 AA problem and no sideways scroll`, async ({
    open,
    page,
  }) => {
    test.slow();
    await page.clock.setFixedTime(new Date(exampleNow));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(answerIntegrations(loaded), `${address}${place}`);
    for (const size of sizes) {
      await page.setViewportSize(size);
      await expect(page.getByText(shows).filter({ visible: true }).first()).toBeVisible();
      await expectAccessible(page);
    }
  });
}

test('a search without an answer leads to a webhook', async ({ open, page }) => {
  await page.setViewportSize(wide);
  await open(answerIntegrations(freshIntegrations), address);
  const search = page.getByRole('main').getByRole('searchbox', { name: 'Search integrations' });
  await search.fill('hub');
  await expect(page.getByRole('button', { name: 'Connect HubSpot' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect Slack' })).toHaveCount(0);
  await search.fill('Pipedrive');
  await expect(page.getByRole('heading', { name: 'No Pipedrive here' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Set up a webhook' }).press('Enter');
  await expect(page).toHaveURL(`${address}/webhooks`);
  await expect(page.getByRole('complementary')).toContainText('What arrives');
});

test('an account is disconnected from its details with the keyboard', async ({ open, page }) => {
  await page.setViewportSize(wide);
  await open(answerIntegrations(usedIntegrations), address);
  const row = page.getByRole('link', { name: 'HubSpot', exact: true });
  await row.press('Enter');
  const panel = page.getByRole('complementary');
  await panel.getByRole('button', { name: 'Disconnect' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Disconnect HubSpot?' });
  await expectAccessible(page);

  const accounts = usedIntegrations.accounts.map((account): PlatformConnection =>
    account.platform === 'hubspot'
      ? { ...account, state: 'not_connected', connection: null }
      : account,
  );
  const hubspot = usedIntegrations.accounts.find(({ platform }) => platform === 'hubspot');
  const removal = `POST /connections/${hubspot?.connection?.id ?? ''}/disconnect`;
  await changeAnswers({
    ...answerIntegrations({ ...usedIntegrations, accounts }),
    [removal]: { status: 204, body: null },
  });
  await dialog.getByRole('button', { name: 'Disconnect' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`${address}(\\?|$)`));
  await expect(page.getByLabel('Connect HubSpot')).toBeVisible();
  await expect(page.getByText('HubSpot is disconnected')).toHaveCount(1);
  expect(await readRequests(removal)).toHaveLength(1);
});

test('the old address of connected accounts still arrives', async ({ open, page }) => {
  await open(
    answerIntegrations(usedIntegrations),
    '/settings/connected-accounts?failed=slack&problem=sign_in_expired',
  );
  await expect(page).toHaveURL(address);
  await expect(page.getByRole('alert')).toContainText('This sign-in has expired. Try again.');
});
