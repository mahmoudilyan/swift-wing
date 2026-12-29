import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRoutesStub, Outlet } from 'react-router';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import {
  exampleNow,
  freshIntegrations,
  usedIntegrations,
  writeId,
} from '../../tests/integration-example.ts';
import { calendlyReach } from '../connect/describe-accounts.ts';
import Integration from '../routes/settings/integration.tsx';
import IntegrationsPage from '../routes/settings/integrations.tsx';
import type { LoadedIntegrations } from './describe-integrations.ts';

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

beforeEach(() => {
  vi.setSystemTime(exampleNow);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const Shell = () => (
  <SwiftwingProvider>
    <Outlet />
  </SwiftwingProvider>
);

async function show(loaded: LoadedIntegrations, address = '/settings/integrations') {
  const action = vi.fn(async ({ request }: { request: Request }) =>
    Object.fromEntries(await request.formData()),
  );
  const Stub = createRoutesStub([
    {
      path: '/',
      Component: Shell,
      children: [
        {
          path: 'settings/integrations',
          Component: IntegrationsPage,
          loader: () => ({ loaded, loadedAt: exampleNow }),
          action,
          children: [{ path: ':integration', Component: Integration }],
        },
      ],
    },
  ]);
  render(<Stub initialEntries={[address]} />);
  await screen.findByRole('heading', { level: 1 });
  return action;
}

const findPanel = () => screen.getByRole('complementary');

test('every group has only what works, with one thing to press', async () => {
  await show(freshIntegrations);
  expect(
    screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent),
  ).toEqual(['Signals come in', 'Leads and messages go out', 'Ad platforms', 'Anything else']);
  expect(screen.getAllByRole('button', { name: /^Connect / })).toHaveLength(6);
  expect(screen.getByRole('link', { name: 'Set it up, website script' })).toHaveProperty(
    'pathname',
    '/settings/website-script',
  );
  expect(screen.getByRole('link', { name: 'Integrations' }).getAttribute('aria-current')).toBe(
    'page',
  );
  expect(screen.queryByText(/coming soon|salesforce|intercom|teams/i)).toBeNull();
});

test('a platform that is not set up here explains why it cannot be connected', async () => {
  await show(usedIntegrations);
  const connect = screen.getByRole('button', { name: 'Connect Meta' });
  expect(connect.getAttribute('aria-disabled')).toBe('true');
  expect(document.getElementById(connect.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    'Not set up on this server',
  );
});

test('the details tell what depends on it, how it went and what it may do', async () => {
  await show(usedIntegrations, '/settings/integrations/hubspot');
  const panel = within(findPanel());
  expect(panel.getByRole('heading', { name: 'HubSpot' })).toBeDefined();
  expect(panel.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
    'Weekly handover to salesWorkflow',
    'مشاهدة الأسعارSignal',
  ]);
  expect(panel.getByText('1,104')).toBeDefined();
  expect(panel.getByText('4 minutes ago')).toBeDefined();
  expect(panel.getByText('It never deletes anything or sends email')).toBeDefined();
  expect(panel.getByText('The 2 above stop or wait when you disconnect it.')).toBeDefined();
  expect(screen.getByRole('link', { name: 'HubSpot' }).getAttribute('aria-current')).toBe('true');
});

test('a connection from before reads no companies, and can be signed in once more', async () => {
  const accounts = usedIntegrations.accounts.map((account) => ({
    ...account,
    needsSignIn: account.platform === 'hubspot',
  }));
  await show({ ...usedIntegrations, accounts }, '/settings/integrations/hubspot');
  const panel = within(findPanel());
  expect(panel.getByRole('button', { name: 'Sign in once more' })).toBeDefined();
  expect(panel.getByText(/Sending contacts goes on without it/)).toBeDefined();
  expect(panel.queryByText('Read companies, to know your customers')).toBeNull();
  cleanup();
  await show(usedIntegrations, '/settings/integrations/hubspot');
  expect(within(findPanel()).getByText('Read companies, to know your customers')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Sign in once more' })).toBeNull();
});

test('disconnecting asks first and names what stops', async () => {
  const action = await show(usedIntegrations, '/settings/integrations/hubspot');
  fireEvent.click(within(findPanel()).getByRole('button', { name: 'Disconnect' }));
  const dialog = await screen.findByRole('dialog', { name: 'Disconnect HubSpot?' });
  expect(dialog.textContent).toContain(
    '1 workflow and 1 signal need HubSpot. Leads stop at its steps, and signals that leave out customers wait, until you connect it again.',
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
  await waitFor(() => {
    expect(action).toHaveBeenCalledOnce();
  });
});

test.each([
  ['hubspot', 'Only an admin of this workspace can disconnect it.'],
  ['slack', 'Only an admin of this workspace can disconnect it.'],
  ['linkedin', 'Only an admin of this workspace can disconnect it or change the account.'],
])('a member reads who can disconnect %s and gets no button for it', async (platform, words) => {
  await show({ ...usedIntegrations, isAdmin: false }, `/settings/integrations/${platform}`);
  const panel = within(findPanel());
  expect(panel.getByText(words)).toBeDefined();
  expect(panel.queryByRole('button', { name: /Disconnect|Change account/ })).toBeNull();
});

test('an admin can disconnect an ad account and change it', async () => {
  await show(usedIntegrations, '/settings/integrations/linkedin');
  const panel = within(findPanel());
  expect(panel.getByRole('button', { name: 'Disconnect' })).toBeDefined();
  expect(panel.getByRole('button', { name: 'Change account' })).toBeDefined();
  expect(panel.queryByText(/^Only an admin/)).toBeNull();
});

test('a member still connects what is not connected and signs in again', async () => {
  await show({ ...usedIntegrations, isAdmin: false }, '/settings/integrations/slack');
  expect(within(findPanel()).getByRole('button', { name: 'Sign in again' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Connect Google Ads' })).toBeDefined();
});

test('Calendly names what can be read, that nothing changes there, and what stops', async () => {
  await show(usedIntegrations, '/settings/integrations/calendly');
  const panel = within(findPanel());
  expect(panel.getByRole('heading', { name: 'Calendly' })).toBeDefined();
  expect(panel.getByText('Ines Falk')).toBeDefined();
  expect(panel.getByRole('link', { name: 'Books a meeting' })).toHaveProperty(
    'pathname',
    `/signals/${writeId(16)}`,
  );
  expect(panel.getByText('Bookings and cancellations')).toBeDefined();
  expect(panel.getByText('See who books or cancels a meeting, and when it starts')).toBeDefined();
  expect(
    panel.getByText('This covers the meetings of everybody in your Calendly organization'),
  ).toBeDefined();
  expect(panel.getByText('It changes nothing in Calendly')).toBeDefined();
  expect(panel.queryByRole('button', { name: 'Change account' })).toBeNull();
  expect(panel.getByText('The one above is switched off when you disconnect it.')).toBeDefined();
  fireEvent.click(panel.getByRole('button', { name: 'Disconnect' }));
  const dialog = await screen.findByRole('dialog', { name: 'Disconnect Calendly?' });
  expect(dialog.textContent).toContain('1 signal is switched off, and stays off');
});

test.each([
  ['user' as const, 'This covers only the meetings of the person who connected it'],
  [null, calendlyReach],
])('whose meetings Calendly tells about: %s', async (meetingsOf, words) => {
  const accounts = usedIntegrations.accounts.map((account) =>
    account.platform === 'calendly' ? { ...account, meetingsOf } : account,
  );
  await show({ ...usedIntegrations, accounts }, '/settings/integrations/calendly');
  expect(within(findPanel()).getByText(words)).toBeDefined();
});

test('Calendly says whose meetings it covers before somebody connects it', async () => {
  await show(freshIntegrations, '/settings/integrations');
  expect(screen.getByText(new RegExp(calendlyReach)).textContent).toContain(
    'Changes nothing there.',
  );
});

test('a member who signed in to another account reads who can change it', async () => {
  await show(
    { ...usedIntegrations, isAdmin: false },
    '/settings/integrations?failed=hubspot&problem=admin_only',
  );
  expect(screen.getByRole('alert').textContent).toContain(
    'Only an admin of this workspace can connect another account instead.',
  );
});

test('a sign-in that ended is said once, at the top, in the row and in the details', async () => {
  await show(usedIntegrations, '/settings/integrations/slack');
  expect(screen.getByText('Slack signed you out')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Sign in again to Slack' })).toBeDefined();
  expect(within(findPanel()).getByRole('button', { name: 'Sign in again' })).toBeDefined();
});

test('coming back from Slack answers what happened, and can be hidden', async () => {
  const accounts = usedIntegrations.accounts.map((account) =>
    account.platform === 'slack' && account.connection !== null
      ? {
          ...account,
          state: 'connected' as const,
          connection: { ...account.connection, signedOutAt: null },
        }
      : account,
  );
  await show({ ...usedIntegrations, accounts }, '/settings/integrations?connected=slack');
  expect(screen.getByText('Slack is connected')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Hide this' }));
  expect(screen.queryByText('Slack is connected')).toBeNull();
});

test('a refused sign-in says what to do', async () => {
  await show(freshIntegrations, '/settings/integrations?failed=hubspot&problem=permission_missing');
  expect(screen.getByRole('alert').textContent).toContain(
    "HubSpot didn't give Swiftwing permission to save contacts.",
  );
});

test('a tool that is not here can be reached through a webhook', async () => {
  await show(freshIntegrations);
  const [search] = screen.getAllByRole('searchbox', { name: 'Search integrations' });
  fireEvent.change(search ?? document.body, { target: { value: 'pipedrive' } });
  expect(screen.getByRole('heading', { name: 'No pipedrive here' })).toBeDefined();
  fireEvent.click(screen.getByRole('link', { name: 'Set up a webhook' }));
  expect(await screen.findByRole('heading', { name: 'Webhooks' })).toBeDefined();
  expect(within(findPanel()).getByLabelText('Example of the JSON').textContent).toContain(
    '"email_verified": false',
  );
});

test.each(['Zapier', 'Make', 'n8n'])('%s is explained through a webhook', async (name) => {
  await show(freshIntegrations, `/settings/integrations/${name.toLowerCase()}`);
  const panel = within(findPanel());
  expect(panel.getByRole('heading', { name })).toBeDefined();
  expect(panel.getAllByRole('listitem').length).toBeGreaterThan(2);
  expect(panel.getByRole('link', { name: 'New signal' })).toBeDefined();
});

test('without a signing key a guide says who can change that', async () => {
  await show(
    { ...freshIntegrations, webhook: { setUp: false, addressCount: 0 } },
    '/settings/integrations/zapier',
  );
  expect(within(findPanel()).getByText(/^Webhooks are not set up on this server/)).toBeDefined();
});

test('an unknown name shows the page without details', async () => {
  await show(freshIntegrations, '/settings/integrations/salesforce');
  expect(screen.queryByRole('complementary')).toBeNull();
});
