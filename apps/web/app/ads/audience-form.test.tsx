import { describeTick } from '@swift-wing/shared';
import type { Estimate, LeftOutGroup, TickNeeds } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { useMoments } from '../use-moments.ts';
import { startDraft } from './audience-draft.ts';
import { AudienceFormPage } from './audience-form.tsx';
import { readSentAudience } from './read-sent-audience.server.ts';
import { useAudienceForm } from './use-audience-form.ts';

const listId = '0193b4c0-0000-7000-8000-000000000001';
const nobody = { waiting: 0, given: null };
const needs: TickNeeds = {
  answers: ['Tick box', 'On paper', 'By phone', 'At a fair', 'Webinar', 'Form ', 'form'].map(
    (how, index) => ({ how, count: 20 - index, isNew: false }),
  ),
  ...{ otherAnswers: 0, hasUsPeople: true, hasGooglePeople: false },
  ...{ agreement: { waiting: 90, given: null }, usNotice: { waiting: 3, given: null } },
  google: nobody,
  waitingFor: [
    { kinds: ['agreement'], count: 90 },
    { kinds: ['us_notice'], count: 3 },
  ],
};
const agreementWords = describeTick('agreement', ['linkedin']);
const noticeWords = describeTick('us_notice', ['linkedin']);
const closedGroup: LeftOutGroup = { country: 'SA', reason: 'closed', count: 7 };
const german: LeftOutGroup = { country: 'DE', reason: 'not_confirmed', count: 90 };
const american: LeftOutGroup = { country: 'US', reason: 'not_confirmed', count: 3 };
const count = (...leftOut: LeftOutGroup[]) => ({
  upTo: leftOut.reduce((rest, group) => rest - group.count, 400),
  ...{ about: null, nobodyBecause: null, leftOut },
});
const estimate: Estimate = {
  leadCount: 400,
  withNameAndCompany: 400,
  withEmail: 400,
  withPhone: 0,
  platforms: [
    {
      ...{ platform: 'linkedin', ...count(closedGroup) },
      withoutTicks: [
        { missing: ['agreement'], ...count(german, closedGroup) },
        { missing: ['us_notice'], ...count(closedGroup, american) },
        { missing: ['agreement', 'us_notice'], ...count(german, closedGroup, american) },
      ],
    },
  ],
  needs,
};

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(cleanup);

type Options = Parameters<typeof useAudienceForm>[0];
const first: Options = {
  answer: undefined,
  context: {
    accounts: [
      {
        platform: 'linkedin',
        state: 'connected',
        connection: null,
        needsSignIn: false,
        meetingsOf: null,
        audienceCount: 0,
        workflowCount: 0,
        stoppedAt: null,
      },
    ],
    companyCountries: null,
    kept: null,
    lists: [{ id: listId, name: 'Freight buyers', leadCount: 400 }],
    names: [],
  },
  start: startDraft(listId),
};
const withoutList: Options = {
  ...first,
  audienceId: '0193b4c0-0000-7000-8000-000000000002',
  context: { ...first.context, companyCountries: ['US'], kept: ['linkedin'] },
  start: { ...startDraft(null), name: 'Freight buyers' },
};

function FormOf({ options }: { options: Options }) {
  const form = useAudienceForm(options);
  return (
    <SwiftwingProvider>
      <AudienceFormPage
        form={form}
        intent="create"
        moments={useMoments(0)}
        returnTo="/ads/new"
        words="Create audience"
        busyWords="Creating audience"
      >
        {null}
      </AudienceFormPage>
    </SwiftwingProvider>
  );
}

type Counted = { error: string } | { value: Estimate };

function openForm(count: () => Counted | Promise<Counted> = () => ({ value: estimate })) {
  const sent = vi.fn<(audience: Record<string, unknown>) => void>();
  const Stub = createRoutesStub([
    {
      path: '/ads/new',
      Component: () => <FormOf options={first} />,
      action: async ({ request }) => {
        sent(readSentAudience(await request.formData()));
        return null;
      },
    },
    { path: '/ads/estimate', action: count },
  ]);
  render(<Stub initialEntries={['/ads/new']} />);
  const field = screen.getByRole('combobox', { name: 'Where does your company work?' });
  return {
    field,
    sent,
    type: (value: string) => {
      fireEvent.change(field, { target: { value } });
    },
    save: () => {
      const [button] = screen.getAllByRole('button', { name: 'Create audience' });
      if (button !== undefined) {
        fireEvent.click(button);
      }
    },
  };
}

test.each([
  ['after the field was left', true],
  ['while the field still has the focus', false],
])('a country that was only half typed stops the save, %s', async (_, isLeft) => {
  const { field, save, sent, type } = openForm();
  type('united states');
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  type('Germ');
  if (isLeft) {
    fireEvent.blur(field);
  }
  save();

  await waitFor(() => {
    expect(document.activeElement).toBe(field);
  });
  expect(screen.getByText('Choose one from the list.')).toBeDefined();
  expect(field.getAttribute('aria-invalid')).toBe('true');
  type('Germa');
  expect(field.getAttribute('aria-invalid')).toBeNull();
  expect(sent).not.toHaveBeenCalled();

  type('');
  save();
  await waitFor(() => {
    expect(sent).toHaveBeenCalledTimes(1);
  });
  expect(sent).toHaveBeenCalledWith(expect.objectContaining({ companyCountries: ['US'] }));
});

function openAnswered(count?: () => Counted | Promise<Counted>) {
  const opened = openForm(count);
  opened.type('united states');
  fireEvent.keyDown(opened.field, { key: 'Enter', code: 'Enter' });
  return opened;
}

test('both ticks are shown once the leads are counted, and are sent with every answer', async () => {
  const { save, sent } = openAnswered();
  const agreement = await screen.findByRole('checkbox', { name: agreementWords });
  const answers = screen.getByRole('region', { name: 'How they agreed' });
  expect(answers.querySelectorAll('li')).toHaveLength(5);
  expect(answers.textContent).toContain('Tick box, 20 people');
  const more = screen.getByRole('button', { name: 'and 2 more' });
  expect(more.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(more);
  expect(answers.querySelectorAll('li')).toHaveLength(7);
  expect(screen.getByRole('button', { name: 'Show fewer' })).toBe(more);

  await screen.findByText('90 people are left out until you tick this.');
  fireEvent.click(agreement);
  fireEvent.click(screen.getByRole('checkbox', { name: noticeWords }));
  expect(screen.queryByText(/are left out until/)).toBeNull();
  save();

  await waitFor(() => {
    expect(sent).toHaveBeenCalledTimes(1);
  });
  const ticks = { answers: needs.answers.map(({ how }) => how), usNotice: true, google: false };
  expect(sent).toHaveBeenCalledWith(expect.objectContaining({ ticks }));
});

test('an audience is saved without a tick too', async () => {
  const { save, sent } = openAnswered();
  await screen.findByRole('checkbox', { name: agreementWords });
  save();
  await waitFor(() => {
    expect(sent).toHaveBeenCalledTimes(1);
  });
  const ticks = { answers: [], usNotice: false, google: false };
  expect(sent).toHaveBeenCalledWith(expect.objectContaining({ ticks }));
});

function readGroups() {
  return screen
    .getAllByRole('listitem')
    .filter((item) => item.closest('section') !== null)
    .map(({ textContent }) => textContent);
}

test('a tick moves its people at once, without counting again', async () => {
  const counted = vi.fn(() => ({ value: estimate }));
  openAnswered(counted);
  const agreement = await screen.findByRole('checkbox', { name: agreementWords });
  const number = screen.getByRole('heading', { level: 2, name: 'Up to 300 people' });
  const region = number.closest('[role="status"]');
  expect(screen.getByRole('heading', { name: '100 leads are left out' })).toBeDefined();
  expect(readGroups()).toEqual([
    'Germany 90 Needs your confirmation',
    "Saudi Arabia 7 Can't be sent for now",
    'United States 3 Needs your confirmation',
  ]);
  await screen.findByText('90 people are left out until you tick this.');
  const asked = counted.mock.calls.length;

  fireEvent.click(agreement);
  expect(region?.textContent).toBe('Up to 390 people');
  fireEvent.click(screen.getByRole('checkbox', { name: noticeWords }));
  expect(region?.textContent).toBe('Up to 393 people');
  expect(readGroups()).toEqual(["Saudi Arabia 7 Can't be sent for now"]);
  fireEvent.click(agreement);
  expect(region?.textContent).toBe('Up to 303 people');
  expect(region?.isConnected).toBe(true);
  expect(counted).toHaveBeenCalledTimes(asked);
});

test('a country of the company that closes everything leaves one line and nothing to do', async () => {
  const { field, type } = openAnswered();
  await screen.findByRole('checkbox', { name: agreementWords });
  const title = screen.getByRole('heading', { name: 'Up to 300 people' });
  const region = title.closest('[role="status"]');
  type('egypt');
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });

  const line = 'Your company works in Egypt, so nobody can be sent for now.';
  expect(region?.textContent).toBe(line);
  expect(screen.getAllByText(line)).toHaveLength(1);
  expect(screen.queryByRole('group', { name: 'Permission' })).toBeNull();
  expect(screen.queryByText(/left out|still need|not counted|Up to|to match\./)).toBeNull();
  expect(screen.getByRole('link', { name: /^Why these rules\?/ })).toBeDefined();
});

function openWith(options: Options, count: () => Counted | Promise<Counted>) {
  const Stub = createRoutesStub([
    { path: '/ads/new', Component: () => <FormOf options={options} /> },
    { path: '/ads/estimate', action: count },
  ]);
  render(<Stub initialEntries={['/ads/new']} />);
}

test('the stored country of the company closes the form in the same way', async () => {
  const counted = vi.fn(() => ({ value: estimate }));
  openWith({ ...first, context: { ...first.context, companyCountries: ['EG'] } }, counted);
  await waitFor(() => {
    expect(counted).toHaveBeenCalled();
  });
  const line = 'Your company works in Egypt, so nobody can be sent for now.';
  expect(screen.getByRole('heading', { level: 2, name: line })).toBeDefined();
  expect(screen.queryByRole('group', { name: 'Permission' })).toBeNull();
  expect(screen.queryByText(/left out|still need|not counted|Up to|to match\./)).toBeNull();
});

test('leads that are still counted for the first country are not called nobody', async () => {
  const answers = [Promise.resolve({ value: { ...estimate, platforms: [] } })];
  const count = vi.fn(() => answers.shift() ?? new Promise<Counted>(() => undefined));
  const { field, type } = openForm(count);
  await screen.findAllByText('400 leads have them');
  const titles: string[] = [];
  const region = screen.getByRole('heading', { name: 'No country yet' }).closest('[role="status"]');
  const watcher = new MutationObserver(() => titles.push(region?.textContent ?? ''));
  watcher.observe(document.body, { childList: true, characterData: true, subtree: true });
  type('united states');
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  await waitFor(() => {
    expect(count).toHaveBeenCalledTimes(2);
  });
  watcher.disconnect();
  expect(titles).not.toContain('Nobody yet');
  expect(region?.textContent).toBe('Counting leads');
});

test('a tick that moves people at one platform only is announced too', async () => {
  const [linkedin] = estimate.platforms;
  const waiting = { upTo: 0, about: null, nobodyBecause: null, leftOut: [] };
  const google = {
    ...waiting,
    ...{ platform: 'google_ads' as const, upTo: 300 },
    withoutTicks: [{ ...waiting, missing: ['google_first_party' as const] }],
  };
  const value: Estimate = {
    ...estimate,
    platforms: linkedin === undefined ? [] : [{ ...linkedin, withoutTicks: [] }, google],
    needs: { ...needs, hasGooglePeople: true, google: { waiting: 300, given: null } },
  };
  const [account] = first.context.accounts;
  const accounts =
    account === undefined ? [] : [account, { ...account, platform: 'google_ads' as const }];
  const context = { ...first.context, accounts, companyCountries: ['US'] };
  openWith({ ...first, context }, () => ({ value }));
  const title = await screen.findByRole('heading', { level: 2, name: 'Up to 393 people' });
  const region = title.closest('[role="status"]');
  expect(region?.textContent).toContain('LinkedIn: Up to 393 of 400. Google Ads: Nobody yet.');
  const tick = screen.getByRole('checkbox', {
    name: describeTick('google_first_party', ['google_ads']),
  });
  fireEvent.click(tick);
  expect(region?.textContent).toContain(
    'LinkedIn: Up to 393 of 400. Google Ads: Up to 300 of 400.',
  );
  expect(region?.isConnected).toBe(true);
});

test('the settings say that people who were sent before can make the number higher', async () => {
  const before = /^Anybody who was sent before and only needs your confirmation stays/;
  openAnswered();
  await screen.findByRole('heading', { name: '100 leads are left out' });
  expect(screen.queryByText(before)).toBeNull();
  cleanup();

  const options = {
    ...first,
    context: { ...first.context, companyCountries: ['US'], kept: ['linkedin' as const] },
  };
  openWith(options, () => ({ value: estimate }));
  expect(await screen.findByText(before)).toBeDefined();
  fireEvent.click(screen.getByRole('checkbox', { name: agreementWords }));
  fireEvent.click(screen.getByRole('checkbox', { name: noticeWords }));
  expect(screen.queryByText(before)).toBeNull();
});

const reachTitle = 'Reach them without a list';

function countReach(closedCount: number): Estimate {
  const closed: LeftOutGroup = { ...closedGroup, count: closedCount };
  const undated: LeftOutGroup = { country: 'DE', reason: 'no_agreement', count: 9 };
  const twice: LeftOutGroup = { ...undated, reason: 'same_person' };
  const withoutTicks = [
    { missing: ['agreement' as const], ...count(closed, german, undated) },
    { missing: ['us_notice' as const], ...count(closed, twice, american) },
    { missing: ['agreement' as const, 'us_notice' as const], ...count(closed, german, undated) },
  ];
  return {
    ...estimate,
    platforms: [{ platform: 'linkedin', ...count(closed, twice), withoutTicks }],
  };
}

test('a way without a list is shown when more than half are left out, whatever is ticked', async () => {
  openAnswered(() => ({ value: countReach(201) }));
  const box = await screen.findByRole('region', { name: reachTitle });
  expect(box.textContent).toContain('for people in Saudi Arabia who run');
  const steps = screen.getByRole('button', { name: 'Show the steps' });
  fireEvent.click(steps);
  for (const name of [agreementWords, noticeWords, agreementWords]) {
    fireEvent.click(screen.getByRole('checkbox', { name }));
    expect(screen.getByRole('region', { name: reachTitle })).toBe(box);
    expect(steps.getAttribute('aria-expanded')).toBe('true');
  }
});

test('people who wait for a tick never bring the way without a list', async () => {
  openAnswered(() => ({ value: countReach(200) }));
  const agreement = await screen.findByRole('checkbox', { name: agreementWords });
  expect(screen.getByRole('heading', { name: '299 leads are left out' })).toBeDefined();
  expect(screen.queryByRole('region', { name: reachTitle })).toBeNull();
  fireEvent.click(agreement);
  expect(screen.getByRole('heading', { name: '212 leads are left out' })).toBeDefined();
  expect(screen.queryByRole('region', { name: reachTitle })).toBeNull();
});

test('the way without a list shows at once when a country closes everything', async () => {
  const { field, type } = openAnswered();
  await screen.findByRole('checkbox', { name: agreementWords });
  expect(screen.queryByRole('region', { name: reachTitle })).toBeNull();
  type('egypt');
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  const box = screen.getByRole('region', { name: reachTitle });
  expect(box.textContent).toContain('Make an ad in Meta for people who run a business');
});

const inEgypt: Options = { ...first, context: { ...first.context, companyCountries: ['EG'] } };

async function changeWithOpenSteps(answers: Counted[]) {
  const count = vi.fn(() => answers.shift() ?? new Promise<Counted>(() => undefined));
  openWith(inEgypt, count);
  const box = await screen.findByRole('region', { name: reachTitle });
  const steps = screen.getByRole('button', { name: 'Show the steps' });
  fireEvent.click(steps);
  const asked = count.mock.calls.length;
  fireEvent.click(screen.getByRole('checkbox', { name: /^Name and company/ }));
  await waitFor(() => {
    expect(count).toHaveBeenCalledTimes(asked + 1);
  });
  expect(screen.getByRole('region', { name: reachTitle })).toBe(box);
  expect(steps.getAttribute('aria-expanded')).toBe('true');
  return box;
}

test('a company in a closed country sees the country of most leads, also while it counts again', async () => {
  const everybody = count(
    { ...closedGroup, count: 390 },
    { ...german, reason: 'closed', count: 10 },
  );
  const platforms = [{ platform: 'linkedin' as const, ...everybody, withoutTicks: [] }];
  const box = await changeWithOpenSteps([{ value: { ...estimate, platforms } }]);
  expect(box.textContent).toContain('for people in Saudi Arabia who run a business');
});

test('open steps stay open in a closed country when a failed count starts again', async () => {
  const box = await changeWithOpenSteps([{ error: 'We could not count the leads.' }]);
  expect(box.textContent).toContain('Make an ad in Meta for people who run a business');
});

const openNote =
  '93 people still need a tick under Permission. Nothing new is sent for them without it.';

test('a change that empties the ticks says so in a region that was there before', async () => {
  const { save, sent } = openAnswered();
  const isOn = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name }).checked;
  await screen.findByRole('checkbox', { name: agreementWords });
  const region = screen.getByRole('group', { name: 'Permission' }).querySelector('[role="status"]');
  expect(region?.textContent).toBe('');
  const press = (name: string) => {
    fireEvent.click(screen.getByRole('checkbox', { name }));
  };
  press('Name and company');
  await screen.findAllByText(openNote);
  press(agreementWords);
  press(noticeWords);
  press('Phone');
  expect([isOn(agreementWords), isOn(noticeWords), region?.textContent]).toEqual([true, true, '']);

  press('Name and company');
  expect([isOn(agreementWords), isOn(noticeWords)]).toEqual([false, false]);
  expect(region?.isConnected).toBe(true);
  expect(region?.textContent).toBe('You added name and company. Please tick again.');
  const [button] = await screen.findAllByRole('button', {
    name: 'Create audience',
    description: openNote,
  });
  expect(button).toBeDefined();

  press(agreementWords);
  press(noticeWords);
  expect(region?.textContent).toBe('');
  expect(screen.queryByText(openNote)).toBeNull();
  save();
  await waitFor(() => {
    expect(sent).toHaveBeenCalledTimes(1);
  });
  expect(sent.mock.calls[0]?.[0]).toMatchObject({ ticks: { usNotice: true } });
});

test.each([
  ['failed', () => ({ error: 'We could not count these leads.' })],
  ['still runs', () => new Promise<Counted>(() => undefined)],
])('the form says who is not sent when the count %s', async (_, count) => {
  openForm(count);
  const note = /^The leads are not counted yet\. If you save now, people who need/;
  expect(screen.queryByText(note)).toBeNull();
  cleanup();

  const { save, sent } = openAnswered(count);
  expect(await screen.findAllByText(note)).toHaveLength(2);
  save();
  await waitFor(() => {
    expect(sent).toHaveBeenCalledTimes(1);
  });
});

test('the form of an audience whose list was deleted counts nobody and asks for nothing', async () => {
  const count = vi.fn(() => ({ value: estimate }));
  const sent = vi.fn<(audience: Record<string, unknown>) => void>();
  const Stub = createRoutesStub([
    {
      path: '/ads/new',
      Component: () => <FormOf options={withoutList} />,
      action: async ({ request }) => {
        sent(readSentAudience(await request.formData()));
        return null;
      },
    },
    { path: '/ads/estimate', action: count },
  ]);
  render(<Stub initialEntries={['/ads/new']} />);
  const [save] = screen.getAllByRole('button', { name: 'Create audience', description: '' });
  if (save !== undefined) {
    fireEvent.click(save);
  }
  await waitFor(() => {
    expect(sent).toHaveBeenCalledTimes(1);
  });
  expect(sent.mock.calls[0]?.[0]).toMatchObject({
    ticks: { answers: [], usNotice: false, google: false },
  });
  expect(count).not.toHaveBeenCalled();
  expect(screen.queryByRole('group', { name: 'Permission' })).toBeNull();
  expect(
    screen.queryByText(/left out|still need|not counted|Nobody yet|Up to|to match\./),
  ).toBeNull();
});
