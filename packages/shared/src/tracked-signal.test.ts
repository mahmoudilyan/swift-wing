import { expect, test } from 'vitest';
import {
  createTrackedSignalSchema,
  offeredSignalKinds,
  signalActionTypes,
  signalFactsSchema,
  signalHitSchema,
  signalKinds,
  signalPriceMicros,
  signalWatches,
  trackedSignalInputSchema,
} from './tracked-signal.ts';

const sheetId = '0199c3b0-0000-7000-8000-000000000001';
const siteId = '0199c3b0-0000-7000-8000-000000000002';
const input = {
  name: 'Pricing visits',
  sheetId,
  settings: { kind: 'page_viewed', siteId, pathContains: ' /pricing ', times: 2, withinDays: 7 },
  actions: [
    { type: 'find_email' },
    { type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } },
  ],
};
const watch = {
  kind: 'technology_changed',
  sheetId,
  technologies: ['zid', 'zid'],
  change: 'any',
};
const jobs = { kind: 'job_posted', sheetId, words: ['Plant Manager'], lookIn: 'title' };
const rounds = { kind: 'funding_raised', sheetId, amountFrom: null };
const accepts = (change: object) =>
  trackedSignalInputSchema.safeParse({ ...input, ...change }).success;

test('reads a signal and fills in the usual limits', () => {
  const signal = trackedSignalInputSchema.parse(input);
  expect(signal).toMatchObject({
    restDays: 7,
    mostPerDay: 50,
    leaveOutSheetIds: [],
    leaveOutCustomers: false,
  });
  expect(signal.settings).toMatchObject({ pathContains: '/pricing' });
  expect(signal.actions.map(({ type }) => type)).toEqual(['find_email', 'post_to_slack']);
});

test('knows every action', () => {
  const actions = [
    { type: 'find_email' },
    { type: 'find_phone' },
    { type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } },
    { type: 'send_to_hubspot' },
    { type: 'call_webhook', url: 'https://hooks.example/a' },
    { type: 'add_to_audience', audienceId: siteId },
    { type: 'start_workflow', workflowId: siteId },
  ];
  expect(actions.map(({ type }) => type)).toEqual(signalActionTypes);
  expect(accepts({ actions })).toBe(true);
  expect(accepts({ actions: [] })).toBe(true);
});

test.each([
  { actions: [{ type: 'find_email' }, { type: 'find_email' }] },
  { actions: [{ type: 'post_to_slack' }] },
  { actions: [{ type: 'call_webhook', url: 'ftp://hooks.example' }] },
  { restDays: 91 },
  { mostPerDay: 0 },
  { mostPerDay: 1001 },
  { settings: { ...input.settings, times: 51 } },
  { settings: { ...input.settings, withinDays: 31 } },
  { settings: { ...watch, technologies: [] } },
  { settings: { ...jobs, words: [] } },
  { settings: { ...jobs, words: ['  '] } },
  {
    settings: { ...jobs, words: Array.from({ length: 21 }, (_, index) => `Job ${String(index)}`) },
  },
  { settings: { ...jobs, lookIn: 'company' } },
  { settings: { ...rounds, amountFrom: 0 } },
  { settings: { ...rounds, amountFrom: 1.5 } },
  { settings: { kind: 'meeting', change: 'moved' } },
  { settings: jobs, creditsPerMonth: 0 },
  { settings: jobs, creditsPerMonth: 100_001 },
  { settings: jobs, creditsPerMonth: null },
  { settings: rounds, creditsPerMonth: 9 },
])('refuses a signal with %j', (change) => {
  expect(accepts(change)).toBe(false);
});

test('a technology signal keeps its companies in the list it watches', () => {
  const signal = trackedSignalInputSchema.parse({ ...input, settings: watch });
  expect(signal.settings).toMatchObject({ technologies: ['zid'] });
  expect(accepts({ settings: { ...watch, sheetId: siteId } })).toBe(false);
});

test('hiring and funding signals keep their companies in the list they watch', () => {
  for (const settings of [jobs, rounds]) {
    expect(accepts({ settings })).toBe(true);
    expect(accepts({ settings: { ...settings, sheetId: siteId } })).toBe(false);
  }
  const { settings } = trackedSignalInputSchema.parse({
    ...input,
    settings: { ...jobs, words: [' Plant Manager', 'plant manager', 'مدير مصنع'] },
  });
  expect(settings).toMatchObject({ words: ['Plant Manager', 'مدير مصنع'] });
});

test('a meeting signal has neither a website nor a watched list', () => {
  const signal = trackedSignalInputSchema.parse({
    ...input,
    settings: { kind: 'meeting', change: 'booked' },
  });
  expect(signal).toMatchObject({ sheetId, settings: { kind: 'meeting', change: 'booked' } });
  expect(signalWatches.meeting).toBe('account');
});

test('only what costs credits has a limit of credits a month', () => {
  const read = (change: object) =>
    trackedSignalInputSchema.parse({ ...input, ...change }).creditsPerMonth;
  expect(read({ settings: jobs })).toBe(100);
  expect(read({ settings: jobs, creditsPerMonth: 1 })).toBe(1);
  expect(read({ settings: rounds, creditsPerMonth: 100_000 })).toBe(100_000);
  expect(read({})).toBeNull();
  expect(read({ creditsPerMonth: 20 })).toBeNull();
  expect(read({ creditsPerMonth: null })).toBeNull();
});

test('a limit that no signal fits under is refused with its reason', () => {
  const { error } = trackedSignalInputSchema.safeParse({
    ...input,
    settings: rounds,
    creditsPerMonth: 9,
  });
  expect(error?.issues).toMatchObject([
    { path: ['creditsPerMonth'], message: 'One signal costs 10 credits. Enter at least that.' },
  ]);
});

test('a job post costs 1 credit, a funding round 10, and the rest nothing', () => {
  expect(signalPriceMicros).toEqual({
    page_viewed: 0,
    form_sent: 0,
    technology_changed: 0,
    job_posted: 1000,
    funding_raised: 10_000,
    meeting: 0,
  });
});

test('offers only the kinds that can be made today', () => {
  expect(offeredSignalKinds).toEqual(['page_viewed', 'form_sent', 'technology_changed', 'meeting']);
  expect(signalKinds).toEqual(expect.arrayContaining([...offeredSignalKinds]));
});

test('reads what is known of a post, a round and a meeting', () => {
  const link = 'https://jobs.example/1';
  const round = {
    kind: 'funding_raised',
    round: 'Series B',
    amount: null,
    announcedOn: '2026-12-20',
    investors: ['Noor Capital'],
    link: null,
  };
  const reads = (facts: object) => signalFactsSchema.safeParse(facts).success;
  expect(
    reads({ kind: 'job_posted', title: 'Buyer', place: '', link, publishedOn: '2026-12-28' }),
  ).toBe(true);
  expect(reads(round)).toBe(true);
  expect(reads({ ...round, investors: Array.from({ length: 6 }, () => 'Fund') })).toBe(false);
  expect(reads({ ...round, link: 'javascript:alert(1)' })).toBe(false);
  expect(
    reads({
      kind: 'meeting',
      change: 'cancelled',
      meetingType: 'Intro call',
      startsAt: '2026-12-29T09:00:00.000Z',
    }),
  ).toBe(true);
});

test('a hit may be of a person without a company', () => {
  const hit = {
    id: siteId,
    happenedAt: '2026-12-29T09:00:00.000Z',
    company: null,
    person: { name: 'Noor Haddad', email: 'noor@gmail.com' },
    signal: { id: sheetId, name: 'Meeting booked', kind: 'meeting' },
    facts: {
      kind: 'meeting',
      change: 'booked',
      meetingType: 'Intro call',
      startsAt: '2026-12-30T09:00:00.000Z',
    },
    source: 'calendly',
    outcome: { state: 'watching' },
    lead: null,
    isNew: true,
  };
  expect(signalHitSchema.parse(hit)).toEqual(hit);
});

test('leaves each list out once, and at most 20', () => {
  const read = (leaveOutSheetIds: readonly string[]) =>
    trackedSignalInputSchema.safeParse({ ...input, leaveOutSheetIds }).data?.leaveOutSheetIds;
  expect(read([siteId, siteId.toUpperCase(), sheetId])).toEqual([siteId, sheetId]);
  const many = Array.from(
    { length: 21 },
    (_, index) => `${siteId.slice(0, -2)}${String(index + 10)}`,
  );
  expect(read(many)).toBeUndefined();
});

test('a new signal carries the request that made it', () => {
  const requestId = '0199c3b0-0000-7000-8000-000000000003';
  expect(createTrackedSignalSchema.parse({ ...input, requestId })).toMatchObject({ requestId });
  expect(createTrackedSignalSchema.safeParse(input).success).toBe(false);
});
