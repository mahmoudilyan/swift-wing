import type {
  SignalCheck,
  SignalFeed,
  SignalHitDetail,
  SignalOptions,
  TrackedSignals,
} from '@swift-wing/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { answerWith, showPage, standInForBrowser } from '../../tests/show-page.tsx';
import {
  arabicCompany,
  createDetail,
  createFeed,
  createHit,
  createOptions,
  createTracked,
  createTrackedList,
  emptyFeed,
  exampleNow,
  exampleTracked,
  stoppedTracked,
  freshOptions,
  personHit,
  writeId,
  writeMoment,
} from '../../tests/signal-example.ts';
import Signals from '../routes/signals/feed.tsx';
import OpenHit from '../routes/signals/hit.tsx';
import Tracked from '../routes/signals/tracked.tsx';
import { readSignalView } from './signal-view.ts';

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

type Shown = {
  feed?: SignalFeed;
  ways?: SignalOptions['kinds'] | null;
  tracked?: TrackedSignals;
  detail?: SignalHitDetail;
  address?: string;
  isFeedSlow?: boolean;
};

async function show({
  address = '/signals',
  detail = createDetail(),
  feed = createFeed(),
  isFeedSlow = false,
  tracked = createTrackedList(),
  ways = null,
}: Shown = {}) {
  const loadFeed = vi.fn(({ request }: { request: Request }) =>
    isFeedSlow
      ? new Promise<never>(() => undefined)
      : {
          feed,
          ways,
          loadedAt: exampleNow,
          view: readSignalView(new URL(request.url).searchParams),
        },
  );
  showPage(
    [
      {
        path: 'signals',
        Component: Signals,
        loader: loadFeed,
        children: [{ path: 'hits/:hitId', Component: OpenHit, loader: () => ({ detail }) }],
      },
      {
        path: 'signals/tracked',
        Component: Tracked,
        loader: () => ({ loadedAt: exampleNow, tracked }),
      },
      { path: 'settings/integrations/slack', Component: () => <h1>Slack</h1> },
    ],
    address,
  );
  await screen.findByRole('heading', { level: 1 });
  return loadFeed;
}

const readRows = (label: string) =>
  within(screen.getByRole('region', { name: label }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => Array.from(row.querySelectorAll('th, td'), ({ textContent }) => textContent));

test('the page of tracked signals says what waits for HubSpot, and the way out', async () => {
  const check: SignalCheck = {
    state: 'hubspot_not_ready',
    obstacle: 'needs_sign_in',
    since: null,
    waiting: 4,
  };
  const tracked = createTrackedList([createTracked({ leaveOutCustomers: true, check })]);
  await show({ address: '/signals/tracked', tracked });
  expect(screen.getByText('An admin has to sign in to HubSpot once more')).toBeDefined();
  expect(screen.getByText(/4 companies and people wait, and go on by themselves/)).toBeDefined();
  expect(screen.getByRole('link', { name: 'Sign in once more' }).getAttribute('href')).toBe(
    '/settings/integrations/hubspot',
  );
});

test('the feed tells when, who, what, how we know and what was done', async () => {
  await show();
  expect(readRows('Signals').map((cells) => cells.join(' | '))).toEqual([
    'NewJust now | Merrow Textiles | Viewed Pricing, 3 times in 7 days | Form on your site | On its way',
    'New9 min ago | Brightwater Cold | Viewed Pricing, 3 times in 7 days | Form on your site | Finding a work email',
    'New40 min ago | Pelican Freight | Sent a form on /demo | Form on your site | Sent to HubSpot, posted to Slack',
    `Today, 08:40 | ${arabicCompany} | Started using Zid | Check of their website | Nothing, only watching`,
    'Yesterday, 16:00 | Sable Creek Brewing | Viewed Pricing, 3 times in 7 days | Form on your site | Not posted, Slack signed outSign in again',
    'Yesterday, 14:20 | Harrow Street Gym | Viewed Pricing, 3 times in 7 days | Form on your site | Held back, acted on not long ago',
    '22 Dec, 06:00 | casaolmo.com | Viewed Pricing, 3 times in 7 days | Form on your site | Marked as wrong',
  ]);
  expect(screen.getByText('98 this month')).toBeDefined();
  expect(screen.getByText('214 more visits had no company to name')).toBeDefined();
  expect(document.body.textContent).not.toContain('andre@pelicanfreight.com');
});

test('opening the page marks its signals as seen, and keeps their dots until you leave', async () => {
  const seen = createFeed({ hits: [createHit({ isNew: false })] });
  const sent = answerWith({ '/signals/live': seen });
  vi.useFakeTimers({ shouldAdvanceTime: true, now: exampleNow });
  await show({ feed: createFeed({ hits: [createHit({ isNew: true })] }) });
  await waitFor(() => {
    expect(sent).toEqual([{ intent: 'mark-seen' }]);
  });
  await vi.advanceTimersByTimeAsync(31_000);
  expect(vi.mocked(fetch)).toHaveBeenCalledWith(
    expect.stringContaining('/signals/live'),
    expect.anything(),
  );
  expect(readRows('Signals')[0]?.[0]).toMatch(/^New/);
  expect(sent).toHaveLength(1);
});

test('phones show the same signals as rows', async () => {
  await show();
  const rows = within(screen.getByRole('list', { name: 'Signals' })).getAllByRole('link');
  expect(rows).toHaveLength(7);
  expect(rows[1]?.textContent).toBe(
    'Brightwater ColdViewed Pricing, 3 times in 7 days, 9 min agoFinding a work email',
  );
});

test('a failure of an account has the way to the account beside it', async () => {
  await show();
  fireEvent.click(
    screen.getByRole('link', { name: 'Sign in again, Not posted, Slack signed out' }),
  );
  expect(await screen.findByRole('heading', { name: 'Slack' })).toBeDefined();
});

test('the menu ticks with counts, and asks for what was ticked', async () => {
  const loadFeed = await show();
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  const forms = await screen.findByLabelText('Forms on your website');
  expect(screen.queryByLabelText('Links you sent')).toBeNull();
  expect(document.getElementById(forms.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    '6',
  );
  fireEvent.click(forms);
  await waitFor(() => {
    expect(loadFeed.mock.lastCall?.[0].request.url).toContain('view=form');
  });
  expect(await screen.findByRole('button', { name: '1 filter' })).toBeDefined();
});

test('nothing found names the choice and clears it', async () => {
  const feed = createFeed({ matching: 0, hits: [], total: 98 });
  const loadFeed = await show({ feed, address: '/signals?view=form,failed' });
  expect(screen.getByRole('heading', { name: 'No signal from a form failed' })).toBeDefined();
  expect(screen.getByText('0 of 98 signals')).toBeDefined();
  expect(screen.getByText('0 signals found')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  await waitFor(() => {
    expect(loadFeed.mock.lastCall?.[0].request.url).not.toContain('view=');
  });
});

test('a search that finds nothing can be cleared', async () => {
  const feed = createFeed({ matching: 0, hits: [], total: 98 });
  await show({ feed, address: '/signals?q=osprey' });
  expect(screen.getByRole('heading', { name: 'No signal matches "osprey"' })).toBeDefined();
  expect(screen.getAllByRole('button', { name: 'Clear search' }).length).toBeGreaterThan(0);
});

test('a website that went quiet is said once, with the way to check it', async () => {
  const silent = {
    id: writeId(300),
    domain: 'kestrel.example',
    lastVisitAt: writeMoment(1200),
    usualMinutes: 20,
  };
  await show({
    feed: createFeed({ silentSites: [silent, { ...silent, id: writeId(9), domain: 'b.example' }] }),
  });
  expect(screen.getByText('No visit from kestrel.example since yesterday, 16:00')).toBeDefined();
  expect(
    screen.getByText('There is usually one every 20 minutes. 1 other website went quiet too.'),
  ).toBeDefined();
  expect(screen.getByRole('link', { name: 'Check the script' })).toHaveProperty(
    'pathname',
    '/settings/website-script',
  );
});

test('before anything is tracked, each way in goes to its next step', async () => {
  await show({ feed: emptyFeed, ways: freshOptions.kinds });
  expect(
    screen.getByRole('heading', { name: 'Hear when a company is worth a call' }),
  ).toBeDefined();
  const pathOf = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
  expect(pathOf('Set up the script: Who visits your website')).toBe('/settings/website-script');
  expect(pathOf('Set up the script: Who sends you a form')).toBe('/settings/website-script');
  expect(pathOf('Make a list: Who starts or stops using a tool')).toBe('/lists/new');
  cleanup();
  await show({ feed: emptyFeed, ways: createOptions().kinds });
  expect(pathOf('Choose a page: Who visits your website')).toBe('/signals/new/page');
});

test('tracked, but nothing happened yet', async () => {
  await show({ feed: emptyFeed });
  expect(screen.getByRole('heading', { name: 'Nothing has happened yet' })).toBeDefined();
});

test('more than one page of signals has a next page', async () => {
  await show({ feed: createFeed({ matching: 120 }) });
  expect(screen.getByText('Page 1 of 3')).toBeDefined();
});

test('the story of a signal opens beside the feed and never hints at a person', async () => {
  await show({ address: `/signals/hits/${writeId(1)}` });
  const panel = within(await screen.findByRole('complementary'));
  expect(panel.getByRole('heading', { name: 'Osprey Tile' })).toBeDefined();
  expect(panel.getByText('Tile maker, United States, 201-500 people')).toBeDefined();
  expect(panel.getByRole('heading', { name: 'Viewed Pricing, 3 times in 7 days' })).toBeDefined();
  expect(panel.getByText('Today, 11:51').parentElement?.textContent).toBe(
    'Today, 11:51/pricing, 1 min 40 s',
  );
  expect(panel.getByText('Google search')).toBeDefined();
  expect(panel.getByText('This names the company, not the person who visited.')).toBeDefined();
  expect(panel.queryByText('Person')).toBeNull();
  expect(panel.getByText('Found a work email')).toBeDefined();
  expect(panel.getByText('0.2 credits')).toBeDefined();
  expect(panel.getByRole('link', { name: 'Open in list' })).toHaveProperty(
    'pathname',
    `/lists/${writeId(301)}/leads/${writeId(401)}`,
  );
});

test('who typed a form is named, because they said so themselves', async () => {
  const hit = createHit({
    person: { name: 'Andre Broussard', email: 'andre@pelicanfreight.com' },
    facts: { kind: 'form_sent', path: '/demo' },
    outcome: { state: 'held', reason: 'do_not_contact' },
  });
  const detail = createDetail({ hit, steps: [], visits: [], cameFrom: null, creditMicros: 0 });
  await show({ detail, address: `/signals/hits/${writeId(1)}` });
  const panel = within(await screen.findByRole('complementary'));
  expect(panel.getByText('Andre Broussard')).toBeDefined();
  expect(panel.queryByText(/not the person/)).toBeNull();
  expect(panel.getByText('Held back, do not contact')).toBeDefined();
});

test('somebody without a company has a story of their own', async () => {
  const about = { industry: null, country: null, size: null };
  const detail = createDetail({
    ...{ hit: personHit, about, visits: [], cameFrom: null, steps: [], creditMicros: 0 },
  });
  await show({
    detail,
    feed: createFeed({ hits: [personHit] }),
    address: `/signals/hits/${writeId(8)}`,
  });
  expect(readRows('Signals')[0]?.slice(1)).toEqual([
    ...['Noor Haddad', 'Booked a meeting, Intro call', 'Calendly', 'Nothing, only watching'],
  ]);
  const panel = within(await screen.findByRole('complementary'));
  expect(panel.getByRole('heading', { name: 'Noor Haddad' })).toBeDefined();
  expect(panel.getByText('noor.haddad@gmail.com')).toBeDefined();
  expect(panel.getByText('No company, this is a personal email.')).toBeDefined();
  expect(panel.queryByText('Website')).toBeNull();
  fireEvent.click(panel.getByRole('button', { name: 'Wrong person' }));
  expect(await screen.findByRole('dialog', { name: 'Is this the wrong person?' })).toBeDefined();
});

test('the story of a job post leads to the post', async () => {
  const link = 'https://jobs.example/controls-engineer';
  const hit = createHit({
    source: 'job_post',
    facts: {
      kind: 'job_posted',
      title: 'Controls engineer',
      place: 'Graz',
      link,
      publishedOn: '2026-12-22',
    },
  });
  const detail = createDetail({ hit, visits: [], cameFrom: null });
  await show({ detail, address: `/signals/hits/${writeId(1)}` });
  const panel = within(await screen.findByRole('complementary'));
  expect(
    panel.getByRole('heading', { name: 'Posted a job, Controls engineer in Graz' }),
  ).toBeDefined();
  expect(panel.getByRole('link', { name: 'jobs.example' }).getAttribute('href')).toBe(link);
  expect(panel.getByText('22 Dec 2026')).toBeDefined();
  expect(panel.queryByText(/not the person who visited/)).toBeNull();
});

test('marking the wrong company asks first, and says when it did not work', async () => {
  const sent = answerWith({ 'mark-wrong': { error: 'We could not reach our server. Try again.' } });
  await show({ address: `/signals/hits/${writeId(1)}` });
  fireEvent.click(await screen.findByRole('button', { name: 'Wrong company' }));
  const dialog = await screen.findByRole('dialog', { name: 'Is this the wrong company?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as wrong' }));
  expect(await within(dialog).findByText(/could not reach our server/)).toBeDefined();
  expect(sent).toEqual([{ intent: 'mark-seen' }, { intent: 'mark-wrong', hitId: writeId(1) }]);
  answerWith({});
  fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as wrong' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

test('what you track tells what each signal watches, does and how it goes', async () => {
  await show({ address: '/signals/tracked' });
  expect(readRows('Tracked signals').map((cells) => cells.join(' | '))).toEqual([
    'Pricing page, twice in 7 days | kestrel.example, pages with /pricing in the address, twice in 7 days | Find work email, post to Slack | On | Live, 2 minutes ago | 38 | 21.4',
    'يبدأ باستخدام زد | Warm companies, Zid started | Nothing, only watch | On | Checking 64 of 212 | 3 | 0',
    'Asks for a demo | kestrel.example, any form | Post to Slack | On | Not posted, Slack signed out, 4 times | 11 | 0',
    'Reads the docs | kestrel.example, pages with /pricing in the address, twice in 7 days | Edited as a workflow | Off | Off since 12 Dec | 0 | 0',
  ]);
  expect(screen.getByText('4 signals, 3 in use')).toBeDefined();
  expect(screen.getByText('21.4 credits used on signals this month')).toBeDefined();
});

test('a paid signal that stopped says so in the list', async () => {
  await show({ address: '/signals/tracked', tracked: createTrackedList(stoppedTracked) });
  const states = readRows('Tracked signals').map((cells) => cells.slice(-3));
  expect(states).toEqual([
    ['Stopped at 10 credits', '100', '10'],
    ['Stopped, no credits left', '4', '4'],
  ]);
});

test('credits are left out when no signal spent any', async () => {
  await show({
    address: '/signals/tracked',
    tracked: createTrackedList([createTracked({ creditMicros: 0 })]),
  });
  expect(screen.queryByRole('columnheader', { name: 'Credits' })).toBeNull();
  expect(screen.queryByText(/credits used/)).toBeNull();
});

test('switching a signal off is shown at once, and undone when it is refused', async () => {
  const sent = answerWith({ switch: { error: 'The website of this signal was deleted.' } });
  await show({ address: '/signals/tracked' });
  const findSwitch = () =>
    screen.getByRole<HTMLInputElement>('switch', { name: 'Asks for a demo in use' });
  fireEvent.click(findSwitch());
  expect(findSwitch().checked).toBe(false);
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'The website of this signal was deleted.',
  );
  expect(findSwitch().checked).toBe(true);
  expect(sent).toEqual([{ intent: 'switch', signalId: writeId(203), enabled: false }]);
});

test('tracked signals are searched and filtered in place', async () => {
  await show({ address: '/signals/tracked?view=failing' });
  expect(readRows('Tracked signals')).toHaveLength(1);
  expect(screen.getByText('1 of 4 signals')).toBeDefined();
  cleanup();
  await show({ address: '/signals/tracked?q=nothing' });
  expect(screen.getByRole('heading', { name: 'No signal matches "nothing"' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
  await waitFor(() => {
    expect(readRows('Tracked signals')).toHaveLength(exampleTracked.length);
  });
});

test('with nothing tracked the page starts the first one', async () => {
  await show({ address: '/signals/tracked', tracked: createTrackedList([]) });
  expect(screen.getByRole('heading', { name: 'You track nothing yet' })).toBeDefined();
});

test('what was just done is said once and can be hidden', async () => {
  await show({ address: '/signals/tracked?done=made' });
  expect(await screen.findByText('Swiftwing is watching for it')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Hide this' }));
  expect(screen.queryByText('Swiftwing is watching for it')).toBeNull();
});

test('going back to what happened shows its shape while it loads', async () => {
  await show({ address: '/signals/tracked', isFeedSlow: true });
  fireEvent.click(screen.getByRole('radio', { name: 'What happened' }));
  expect(await screen.findByText('Loading signals')).toBeDefined();
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'What happened' }).checked).toBe(true);
  expect(
    screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search companies' }).disabled,
  ).toBe(true);
  expect(screen.queryByText(/in use$/)).toBeNull();
});
