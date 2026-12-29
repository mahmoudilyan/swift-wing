import { signalKinds } from '@swift-wing/shared';
import type { SignalKind, SignalOptions, TrackedSignal } from '@swift-wing/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { answerWith, showPage, standInForBrowser } from '../../tests/show-page.tsx';
import {
  createOptions,
  createPreview,
  createTracked,
  customersId,
  exampleNow,
  exampleTracked,
  freshOptions,
  fundingTracked,
  hiringTracked,
  listId,
  meetingTracked,
  shutOutPreview,
  siteId,
  writeId,
} from '../../tests/signal-example.ts';
import { calendlyReach } from '../connect/describe-accounts.ts';
import ChooseSignal from '../routes/signals/choose.tsx';
import EditSignalPage from '../routes/signals/edit.tsx';
import NewSignalPage from '../routes/signals/new.tsx';
import { findKind } from './describe-signals.ts';
import type { FormSites } from './use-signal-form.ts';

vi.mock('@clerk/react-router', () => ({ getToken: () => Promise.resolve(null) }));
vi.mock('../use-time-zone.ts', () => ({ useTimeZone: () => 'UTC' }));

beforeEach(() => {
  vi.setSystemTime(exampleNow);
  standInForBrowser();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const readyForms: FormSites = { isAdmin: true, sites: [{ id: siteId, readsForms: true }] };
const oneList = createOptions().lists.slice(0, 1);

type Shown = {
  options?: SignalOptions;
  formSites?: FormSites;
  signal?: TrackedSignal;
  kind?: SignalKind;
};

async function show(
  address: string,
  { formSites = readyForms, kind, options = createOptions(), signal = createTracked() }: Shown = {},
) {
  const loadedAt = exampleNow;
  showPage(
    [
      {
        path: 'signals/new',
        Component: ChooseSignal,
        loader: () => ({ kinds: options.kinds, loadedAt, sites: options.sites }),
      },
      {
        path: 'signals/new/:kind',
        Component: NewSignalPage,
        loader: ({ params }) => ({
          formSites,
          kind: kind ?? findKind(params['kind']),
          loadedAt,
          options,
          requestId: writeId(900),
        }),
      },
      {
        path: 'signals/:signalId',
        Component: EditSignalPage,
        loader: () => ({ formSites, loadedAt, options, signal }),
      },
      { path: 'signals/tracked', Component: () => <h1>What you track</h1> },
      { path: 'lists/new', Component: () => <h1>New list</h1> },
    ],
    address,
  );
  await screen.findByRole('heading', { level: 1 });
}

const press = (name: string) => {
  const [button] = screen.getAllByRole('button', { name });
  if (button === undefined) {
    throw new Error(`There is no button ${name}.`);
  }
  fireEvent.click(button);
};
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

test('only the kinds that work are offered, each with its price', async () => {
  await show('/signals/new');
  expect(screen.getByText('kestrel.example is live, last visit 2 minutes ago.')).toBeDefined();
  expect(
    screen
      .getAllByRole('link')
      .map(({ textContent }) => textContent)
      .slice(-4),
  ).toEqual([
    'Visits a pagePricing, a product, or any page you pick1 in use',
    'Sends a formNames the person, by the email they typeNo credits',
    'Starts or stops using a toolSuch as a rival, or one you work withNo credits',
    'Books or cancels a meetingIn your Calendly accountNo credits',
  ]);
  expect(document.body.textContent).not.toMatch(/linkedin|news|hiring|promoted/i);
});

test('a kind that misses something goes to where that is made', async () => {
  await show('/signals/new', { options: freshOptions });
  const linkOf = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href');
  expect(linkOf(/^Visits a page/)).toBe('/settings/website-script');
  expect(linkOf(/^Starts or stops/)).toBe('/lists/new');
  expect(linkOf(/^Books or cancels a meetingNeeds your Calendly account/)).toBe(
    '/signals/new/meeting',
  );
  cleanup();
  await show('/signals/new/page', { options: freshOptions });
  expect(screen.getByRole('heading', { name: 'Set up the website script first' })).toBeDefined();
  cleanup();
  await show('/signals/new/tool', { options: freshOptions });
  expect(screen.getByRole('heading', { name: 'Make a list first' })).toBeDefined();
});

test('a meeting asks for Calendly first, and comes back to the form', async () => {
  await show('/signals/new/meeting', { options: freshOptions });
  expect(screen.getByRole('heading', { name: 'Connect Calendly first' })).toBeDefined();
  const form = screen.getByRole('button', { name: 'Connect Calendly' }).closest('form');
  expect(form?.getAttribute('action')).toBe('/connect/calendly/start');
  expect(screen.getByText(new RegExp(calendlyReach))).toBeDefined();
  expect(form?.querySelector('[name="returnTo"]')).toHaveProperty('value', '/signals/new/meeting');
  cleanup();
  const kinds = [{ kind: 'meeting' as const, needs: 'server' as const, inUse: 0 }];
  await show('/signals/new/meeting', { options: createOptions({ kinds }) });
  expect(
    screen.getByRole('heading', { name: 'Calendly is not set up on this server' }),
  ).toBeDefined();
  expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull();
  cleanup();
  await show('/signals/new', { options: createOptions({ kinds }) });
  expect(screen.getByRole('link', { name: /^Books or cancels/ }).textContent).toContain(
    'Not set up on this server',
  );
});

test('a signal about meetings asks which ones count and where people go', async () => {
  const sent = answerWith({ create: {} });
  await show('/signals/new/meeting', { options: createOptions({ lists: oneList }) });
  expect(screen.queryByLabelText('Website')).toBeNull();
  expect(screen.queryByLabelText('List to watch')).toBeNull();
  expect(screen.getByRole('heading', { name: 'It starts with the next meeting' })).toBeDefined();
  expect(screen.getByRole('combobox', { name: 'Add the person to' })).toHaveProperty(
    'value',
    'Warm companies',
  );
  expect(screen.getByText(/^Once for each company in 7 days/).textContent).toContain(
    'Somebody without a company counts alone.',
  );
  expect(screen.queryByText(/A cancellation counts apart/)).toBeNull();
  fireEvent.click(screen.getByRole('combobox', { name: 'What happened to the meeting' }));
  fireEvent.click(await screen.findByText('Booked or cancelled'));
  expect(screen.getByText(/^Once for each company in 7 days/).textContent).toContain(
    'A cancellation counts apart from a booking.',
  );
  expect(screen.getByLabelText('Signal name')).toHaveProperty(
    'value',
    'Books or cancels a meeting',
  );
  press('Start tracking');
  await waitFor(() => {
    expect(sent.find(({ intent }) => intent === 'create')).toMatchObject({
      signal: { sheetId: listId, settings: { kind: 'meeting', change: 'any' }, actions: [] },
    });
  });
});

test('a meeting signal that lost its account says where to connect it again', async () => {
  const address = `/signals/${meetingTracked.id}`;
  const lostWords = 'Calendly is not connected';
  await show(address, { options: freshOptions, signal: meetingTracked });
  expect(screen.getByText(lostWords)).toBeDefined();
  expect(screen.getByRole('link', { name: 'Connect Calendly' }).getAttribute('href')).toBe(
    '/settings/integrations',
  );
  cleanup();
  await show(address, { signal: meetingTracked });
  expect(screen.queryByText(lostWords)).toBeNull();
});

test('each kind says what a list is for when there is none', async () => {
  const wordsOf: Record<SignalKind, string> = {
    page_viewed: 'Companies that visit your website are added to a list.',
    form_sent: 'Companies that send you a form are added to a list.',
    technology_changed: 'Swiftwing checks the websites of the companies in a list.',
    job_posted: 'Swiftwing looks for job posts from the companies in a list.',
    funding_raised: 'Swiftwing looks for new rounds of the companies in a list.',
    meeting: 'People who book or cancel a meeting are added to a list.',
  };
  for (const kind of signalKinds) {
    const options = createOptions({ kinds: [{ kind, needs: 'list', inUse: 0 }], lists: [] });
    await show('/signals/new/any', { kind, options });
    expect(screen.getByText(wordsOf[kind])).toBeDefined();
    cleanup();
  }
});

test('each kind says from when it counts', async () => {
  answerWith({});
  const wordsOf: Record<SignalKind, string> = {
    page_viewed: 'It counts from now. Past visits stay as they are.',
    form_sent: 'It counts from now. Forms sent before stay as they are.',
    technology_changed:
      'It counts from now. The first check of a website is only the start to compare with.',
    job_posted: 'It counts from now. Earlier job posts stay as they are.',
    funding_raised: 'It counts from now. Each company is checked once a week.',
    meeting: 'It counts from now. Earlier bookings and cancellations stay as they are.',
  };
  for (const kind of signalKinds) {
    await show('/signals/new/any', { kind });
    expect(screen.getAllByText(wordsOf[kind])).not.toHaveLength(0);
    cleanup();
  }
});

test('a website kind without a list of its own asks for one for new leads', async () => {
  const kinds = [
    { kind: 'page_viewed' as const, needs: 'list' as const, inUse: 0 },
    { kind: 'technology_changed' as const, needs: 'list' as const, inUse: 0 },
  ];
  await show('/signals/new', { options: createOptions({ kinds }) });
  const noteOf = (name: RegExp) => screen.getByRole('link', { name }).textContent;
  expect(noteOf(/^Visits a page/)).toContain('Needs a list for new leads');
  expect(noteOf(/^Starts or stops/)).toContain('Needs a list with companies');
});

test('a page signal counts the last 30 days and is saved once', async () => {
  const sent = answerWith({
    preview: { value: createPreview() },
    create: { value: { id: writeId(210) } },
  });
  await show('/signals/new/page', { options: createOptions({ lists: oneList }) });
  expect(await screen.findByRole('heading', { name: '8 companies in 30 days' })).toBeDefined();
  expect(
    within(screen.getByRole('list', { name: 'Companies' })).getAllByRole('listitem'),
  ).toHaveLength(7);
  press('See all 8');
  expect(screen.getByText('Yarrow & Pine')).toBeDefined();
  expect(screen.getByLabelText('Signal name')).toHaveProperty(
    'value',
    'Pricing page, twice in 7 days',
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Find work email' }));
  press('Start tracking');
  press('Starting');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent.filter(({ intent }) => intent === 'create')).toEqual([
    {
      intent: 'create',
      signal: {
        requestId: writeId(900),
        name: 'Pricing page, twice in 7 days',
        sheetId: listId,
        settings: {
          kind: 'page_viewed',
          siteId,
          pathContains: '/pricing',
          times: 2,
          withinDays: 7,
        },
        restDays: 7,
        mostPerDay: 50,
        creditsPerMonth: null,
        leaveOutSheetIds: [],
        leaveOutCustomers: false,
        actions: [{ type: 'find_email' }],
      },
    },
  ]);
});

test('a paid signal shows its price and its limit, and saves the limit', async () => {
  const sent = answerWith({ save: {} });
  await show(`/signals/${hiringTracked.id}`, { signal: hiringTracked });
  const cost = within(screen.getByRole('region', { name: 'What it costs' }));
  expect(cost.getByText('Each job post')).toBeDefined();
  expect(cost.getByText('1 credit')).toBeDefined();
  expect(cost.getByText('100 credits')).toBeDefined();
  type('Credits a month', '');
  press('Save');
  expect(await screen.findByText('Enter 1 to 100,000 credits.')).toBeDefined();
  expect(cost.queryByText('100 credits')).toBeNull();
  type('Credits a month', '250');
  expect(cost.getByText('250 credits')).toBeDefined();
  press('Save');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent).toMatchObject([{ intent: 'save', signal: { creditsPerMonth: 250 } }]);
});

test('a round has its own price, and a free signal has neither price nor limit', async () => {
  answerWith({ preview: { value: createPreview() } });
  await show(`/signals/${fundingTracked.id}`, { signal: fundingTracked });
  expect(screen.getByText('Each round')).toBeDefined();
  expect(screen.getByText('10 credits')).toBeDefined();
  expect(screen.getByRole('heading', { name: 'It starts with the next round' })).toBeDefined();
  cleanup();
  await show(`/signals/${writeId(201)}`);
  expect(screen.queryByLabelText('Credits a month')).toBeNull();
  expect(screen.queryByRole('region', { name: 'What it costs' })).toBeNull();
});

test('what is missing is said beside its field, and nothing is sent', async () => {
  const sent = answerWith({ preview: { value: createPreview() } });
  await show('/signals/new/page');
  expect(screen.getByRole('heading', { name: 'How often would it come in?' })).toBeDefined();
  type('Visits at least visits', '');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Call a webhook' }));
  press('Start tracking');
  expect(await screen.findByText('Choose a list.')).toBeDefined();
  expect(screen.getByText('Enter 1 to 50 visits.')).toBeDefined();
  expect(screen.getByText('Enter an address that starts with https://.')).toBeDefined();
  expect(sent).toEqual([]);
});

test('a refusal is said at the top and keeps what was filled in', async () => {
  answerWith({
    preview: { error: 'We could not reach our server. Try again.' },
    create: { error: 'You track 50 signals already.' },
  });
  await show('/signals/new/page', { options: createOptions({ lists: oneList }) });
  expect(await screen.findByText('We could not reach our server. Try again.')).toBeDefined();
  type('Signal name', 'Looks at prices');
  press('Start tracking');
  expect(await screen.findByText('You track 50 signals already.')).toBeDefined();
  expect(screen.getByLabelText('Signal name')).toHaveProperty('value', 'Looks at prices');
});

test('when nobody fits, the rule that shuts them out can be relaxed', async () => {
  const sent = answerWith({ preview: { value: shutOutPreview } });
  await show('/signals/new/page', { options: createOptions({ lists: oneList }) });
  type('Visits at least visits', '20');
  expect(await screen.findByRole('heading', { name: '20 visits leave nobody' })).toBeDefined();
  press('Use 2 visits');
  expect(screen.getByLabelText('Visits at least visits')).toHaveProperty('value', '2');
  await waitFor(() => {
    expect(sent.at(-1)).toMatchObject({ signal: { settings: { times: 2 } } });
  });
});

test('a form signal turns on reading forms in the same step', async () => {
  const sent = answerWith({
    preview: { value: createPreview() },
    'read-forms': {},
    create: { value: { id: writeId(210) } },
  });
  await show('/signals/new/form', {
    options: createOptions({ lists: oneList }),
    formSites: { isAdmin: true, sites: [{ id: siteId, readsForms: false }] },
  });
  press('Start tracking');
  expect(await screen.findByText('Turn this on to hear about sent forms.')).toBeDefined();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Read the work email from sent forms' }));
  press('Start tracking');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent.map(({ intent }) => intent).filter((intent) => intent !== 'preview')).toEqual([
    'read-forms',
    'create',
  ]);
});

test('somebody who is no admin is told who can turn on reading forms', async () => {
  const sent = answerWith({ preview: { value: createPreview() } });
  await show('/signals/new/form', {
    options: createOptions({ lists: oneList }),
    formSites: { isAdmin: false, sites: [{ id: siteId, readsForms: false }] },
  });
  expect(screen.queryByRole('checkbox', { name: /Read the work email/ })).toBeNull();
  press('Start tracking');
  expect(await screen.findByText('Ask an admin to turn on reading sent forms.')).toBeDefined();
  expect(sent.some(({ intent }) => intent !== 'preview')).toBe(false);
});

test('a signal whose website is gone asks for another, with the way to add one', async () => {
  const sent = answerWith({ preview: { error: 'This website was deleted. Choose another.' } });
  const options = createOptions({ lists: oneList, sites: [] });
  await show(`/signals/${writeId(201)}`, { options });
  expect(screen.getByRole('link', { name: 'Set it up' }).getAttribute('href')).toBe(
    '/settings/website-script',
  );
  expect(
    screen.getByText('Choose a website and a list to see it for the last 30 days.'),
  ).toBeDefined();
  type('Page address contains', '/prices');
  press('Save');
  expect(await screen.findByText('Choose a website.')).toBeDefined();
  expect(sent).toEqual([]);
});

test('a signal about tools keeps companies in the list it watches', async () => {
  answerWith({ preview: { value: createPreview() } });
  await show('/signals/new/tool');
  expect(screen.queryByLabelText('Add the company to')).toBeNull();
  fireEvent.click(screen.getByRole('combobox', { name: 'Add a tool' }));
  fireEvent.click(await screen.findByText('Zid زد, online stores'));
  expect(screen.getByRole('button', { name: 'Remove Zid' })).toBeDefined();
  expect(screen.getByLabelText('Signal name')).toHaveProperty('value', 'Starts using Zid');
});

const accountOf = (state: 'not_connected' | 'signed_out' | 'not_set_up') => ({
  state,
  name: null,
  since: state === 'signed_out' ? '2026-12-23T09:00:00.000Z' : null,
  readsCompanies: false,
});

test('an action that cannot run says why, with the way out beside it', async () => {
  answerWith({});
  await show('/signals/new/page', {
    options: createOptions({
      accounts: { slack: accountOf('signed_out'), hubspot: accountOf('not_connected') },
      webhooks: { setUp: false, allowsPrivate: false, signingSecret: null },
      audiences: [],
      workflows: [],
    }),
  });
  const isDisabled = (name: string) =>
    screen.getByRole<HTMLInputElement>('checkbox', { name }).disabled;
  expect(screen.getByText('Signed out on 23 December')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Sign in again to Slack' })).toBeDefined();
  expect(screen.getAllByRole('button', { name: 'Connect HubSpot' })).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'New audience' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'New workflow' })).toBeDefined();
  expect(
    ['Find work email', 'Post to Slack', 'Send to HubSpot', 'Call a webhook'].map(isDisabled),
  ).toEqual([false, true, true, true]);
});

test('customers can be left out once HubSpot may be read', async () => {
  const { accounts } = createOptions();
  const showWith = async (hubspot: Partial<typeof accounts.hubspot>, signal = createTracked()) => {
    cleanup();
    const sent = answerWith({ preview: { value: createPreview() }, save: {} });
    const options = createOptions({
      accounts: { ...accounts, hubspot: { ...accounts.hubspot, ...hubspot } },
    });
    await show(`/signals/${signal.id}`, { options, signal });
    return sent;
  };
  const findChoice = () =>
    screen.getByRole<HTMLInputElement>('checkbox', { name: 'Customers in HubSpot' });

  await showWith({ state: 'connected' });
  expect(findChoice().disabled).toBe(true);
  expect(
    document.getElementById(findChoice().getAttribute('aria-describedby') ?? '')?.textContent,
  ).toBe(
    'Swiftwing may not read companies in your HubSpot yet. An admin has to sign in once more. Signals that leave out customers wait until then.',
  );
  expect(screen.getByRole('button', { name: 'Sign in once more to HubSpot' })).toBeDefined();

  const sent = await showWith({ state: 'connected', readsCompanies: true });
  expect(findChoice()).toMatchObject({ checked: false, disabled: false });
  fireEvent.click(findChoice());
  expect(await screen.findByText(/They are still in this count/)).toBeDefined();
  press('Save');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent.find(({ intent }) => intent === 'save')).toMatchObject({
    signal: { leaveOutCustomers: true },
  });

  await showWith({ state: 'not_connected' }, createTracked({ leaveOutCustomers: true }));
  expect(findChoice()).toMatchObject({ checked: true, disabled: false });
});

test('sample data offers no action that sends it anywhere', async () => {
  answerWith({});
  await show('/signals/new/page', { options: createOptions({ isSample: true }) });
  const isDisabled = (name: string) =>
    screen.getByRole<HTMLInputElement>('checkbox', { name }).disabled;
  expect(
    [
      ...['Find work email', 'Start a workflow'],
      ...['Post to Slack', 'Call a webhook', 'Add to an ad audience'],
    ].map(isDisabled),
  ).toEqual([false, false, true, true, true]);
  expect(screen.getAllByText("Sample data can't be sent anywhere")).toHaveLength(3);
});

test('the channel is chosen from the channels of Slack', async () => {
  answerWith({
    '/workflows/options/slack-channels': [
      { id: 'C1', name: 'sales', isPrivate: false },
      { id: 'C2', name: 'مبيعات', isPrivate: false },
    ],
  });
  await show('/signals/new/page');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Post to Slack' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Slack channel' }));
  fireEvent.click(await screen.findByText('#مبيعات'));
  expect(screen.getByRole('combobox', { name: 'Slack channel' })).toHaveProperty(
    'value',
    '#مبيعات',
  );
});

test('a signal opens with what was saved, and saves the change', async () => {
  const sent = answerWith({ preview: { value: createPreview() }, save: {} });
  await show(`/signals/${writeId(201)}`);
  expect(
    screen.getByRole<HTMLInputElement>('checkbox', { name: 'Companies in عملاؤنا' }).checked,
  ).toBe(true);
  type('Signal name', 'تسعير');
  press('Save');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent.find(({ intent }) => intent === 'save')).toMatchObject({
    signalId: writeId(201),
    signal: { name: 'تسعير', leaveOutSheetIds: [customersId] },
  });
});

test('a signal edited as a workflow shows the way there instead of the steps', async () => {
  answerWith({ preview: { value: createPreview() } });
  const signal = exampleTracked.at(-1);
  await show(`/signals/${writeId(204)}`, signal === undefined ? {} : { signal });
  expect(screen.queryByRole('checkbox', { name: 'Find work email' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Reads the docs' }).getAttribute('href')).toBe(
    `/workflows/${writeId(501)}`,
  );
});

test('deleting asks first and tells what stays', async () => {
  const sent = answerWith({ preview: { value: createPreview() }, delete: {} });
  await show(`/signals/${writeId(201)}`);
  press('Delete signal');
  const dialog = await screen.findByRole('dialog', { name: 'Delete this signal?' });
  expect(dialog.textContent).toContain('Companies it found stay in your list.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete signal' }));
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
  expect(sent).toContainEqual({ intent: 'delete', signalId: writeId(201) });
});

test('leaving with changes asks first', async () => {
  answerWith({ preview: { value: createPreview() } });
  await show(`/signals/${writeId(201)}`);
  type('Signal name', 'Other');
  fireEvent.click(screen.getByRole('link', { name: 'Cancel' }));
  expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeDefined();
  press('Leave');
  expect(await screen.findByRole('heading', { name: 'What you track' })).toBeDefined();
});
