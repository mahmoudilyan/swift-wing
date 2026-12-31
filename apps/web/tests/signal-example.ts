import type {
  SignalFeed,
  SignalHit,
  SignalHitDetail,
  SignalOptions,
  SignalPreview,
  TrackedSignal,
  TrackedSignals,
} from '@swift-wing/shared';
import { signalFilters } from '@swift-wing/shared';
import { exampleNow, writeId } from './integration-example.ts';

export { exampleNow, writeId };

const minuteMs = 60_000;

export function writeMoment(minutesAgo: number) {
  return new Date(exampleNow - minutesAgo * minuteMs).toISOString();
}

export const arabicCompany = 'شركة المراعي للتجارة';
export const siteId = writeId(300);
export const listId = writeId(301);
export const customersId = writeId(302);
export const liveListId = writeId(303);

export function createHit(change: Partial<SignalHit> = {}): SignalHit {
  return {
    id: writeId(1),
    happenedAt: writeMoment(9),
    company: { name: 'Brightwater Cold', domain: 'brightwater.com' },
    person: null,
    signal: { id: writeId(201), name: 'Pricing page, twice in 7 days', kind: 'page_viewed' },
    facts: { kind: 'page_viewed', path: '/pricing', title: 'Pricing', times: 3, withinDays: 7 },
    source: 'form',
    outcome: { state: 'running', action: 'find_email', results: [] },
    lead: { listId, leadId: writeId(401) },
    isNew: true,
    ...change,
  };
}

const started = {
  kind: 'technology_changed',
  technology: 'zid',
  change: 'started',
} as const;

export const exampleHits: SignalHit[] = [
  createHit({
    id: writeId(1),
    happenedAt: writeMoment(0),
    company: { name: 'Merrow Textiles', domain: 'merrow.com' },
    outcome: { state: 'running', action: null, results: [] },
  }),
  createHit({ id: writeId(2) }),
  createHit({
    id: writeId(3),
    happenedAt: writeMoment(40),
    company: { name: 'Pelican Freight', domain: 'pelicanfreight.com' },
    person: { name: 'Andre Broussard', email: 'andre@pelicanfreight.com' },
    facts: { kind: 'form_sent', path: '/demo' },
    outcome: { state: 'done', results: ['sent_to_hubspot', 'posted_to_slack'] },
  }),
  createHit({
    id: writeId(4),
    happenedAt: writeMoment(200),
    company: { name: arabicCompany, domain: 'almarai.example' },
    facts: started,
    source: 'website_check',
    outcome: { state: 'watching' },
    isNew: false,
  }),
  createHit({
    id: writeId(5),
    happenedAt: writeMoment(1200),
    company: { name: 'Sable Creek Brewing', domain: 'sablecreek.beer' },
    outcome: {
      state: 'failed',
      action: 'post_to_slack',
      results: [],
      code: 'signed_out',
      detail: null,
    },
    isNew: false,
  }),
  createHit({
    id: writeId(6),
    happenedAt: writeMoment(1300),
    company: { name: 'Harrow Street Gym', domain: 'harrowstreet.fit' },
    outcome: { state: 'held', reason: 'resting' },
    isNew: false,
  }),
  createHit({
    id: writeId(7),
    happenedAt: writeMoment(9000),
    company: { name: '', domain: 'casaolmo.com' },
    outcome: { state: 'wrong' },
    lead: null,
    isNew: false,
  }),
];

export const personHit = createHit({
  id: writeId(8),
  happenedAt: writeMoment(9),
  company: null,
  person: { name: 'Noor Haddad', email: 'noor.haddad@gmail.com' },
  signal: { id: writeId(207), name: 'Books a meeting', kind: 'meeting' },
  facts: {
    kind: 'meeting',
    change: 'booked',
    meetingType: 'Intro call',
    startsAt: '2027-01-04T09:00:00.000Z',
  },
  source: 'calendly',
  outcome: { state: 'watching' },
});

export const noCounts: SignalFeed['counts'] = {
  script: 0,
  form: 0,
  link: 0,
  website_check: 0,
  job_post: 0,
  news: 0,
  calendly: 0,
  running: 0,
  done: 0,
  failed: 0,
  held: 0,
  watching: 0,
  wrong: 0,
};

export function createFeed(change: Partial<SignalFeed> = {}): SignalFeed {
  const hits = change.hits ?? exampleHits;
  const counts = { ...noCounts };
  for (const filter of signalFilters) {
    counts[filter] = hits.filter(
      ({ outcome, source }) => outcome.state === filter || source === filter,
    ).length;
  }
  return {
    total: hits.length,
    thisMonth: 98,
    matching: hits.length,
    counts,
    unnamedVisits: 214,
    silentSites: [],
    hits,
    ...change,
  };
}

export const emptyFeed = createFeed({ hits: [], thisMonth: 0, unnamedVisits: 0 });

export function createDetail(change: Partial<SignalHitDetail> = {}): SignalHitDetail {
  const workflow = { id: writeId(501), name: 'Pricing page, twice in 7 days' };
  return {
    hit: createHit({
      company: { name: 'Osprey Tile', domain: 'ospreytile.co' },
      outcome: { state: 'done', results: ['email_found', 'posted_to_slack'] },
      source: 'script',
    }),
    about: { industry: 'Tile maker', country: 'US', size: '201-500' },
    visits: [
      {
        at: writeMoment(9),
        path: '/pricing',
        title: 'Pricing',
        seconds: 100,
        isCounted: true,
      },
      { at: writeMoment(13), path: '/palletiser', title: '', seconds: null, isCounted: false },
      { at: writeMoment(1600), path: '/pricing', title: '', seconds: 48, isCounted: true },
    ],
    cameFrom: 'Google search',
    steps: [
      {
        workflow,
        action: 'find_email',
        state: 'done',
        result: 'email_found',
        code: null,
        detail: null,
      },
      {
        workflow,
        action: 'post_to_slack',
        state: 'done',
        result: 'posted_to_slack',
        code: null,
        detail: null,
      },
    ],
    creditMicros: 2000,
    listName: 'Warm companies',
    ...change,
  };
}

export function createTracked(change: Partial<TrackedSignal> = {}): TrackedSignal {
  const name = change.name ?? 'Pricing page, twice in 7 days';
  return {
    id: writeId(201),
    kind: 'page_viewed',
    watches: 'kestrel.example, pages with /pricing in the address, twice in 7 days',
    settings: { kind: 'page_viewed', siteId, pathContains: '/pricing', times: 2, withinDays: 7 },
    sheetId: listId,
    listName: 'Warm companies',
    restDays: 7,
    mostPerDay: 50,
    monthlyLimitMicros: null,
    leaveOutSheetIds: [customersId],
    leaveOutCustomers: false,
    actions: [
      { type: 'find_email' },
      { type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } },
    ],
    enabled: true,
    isDetached: false,
    workflow: { id: writeId(501), name, enabled: true },
    check: { state: 'live', lastVisitAt: writeMoment(2) },
    thisMonth: 38,
    heldThisMonth: 7,
    creditMicros: 214_000,
    createdAt: writeMoment(50_000),
    ...change,
    name,
  };
}

export const exampleTracked: TrackedSignal[] = [
  createTracked(),
  createTracked({
    id: writeId(202),
    name: 'يبدأ باستخدام زد',
    kind: 'technology_changed',
    watches: 'Warm companies, Zid started',
    settings: {
      kind: 'technology_changed',
      sheetId: listId,
      technologies: ['zid'],
      change: 'started',
    },
    actions: [],
    check: { state: 'checking', done: 64, total: 212 },
    thisMonth: 3,
    creditMicros: 0,
  }),
  createTracked({
    id: writeId(203),
    name: 'Asks for a demo',
    kind: 'form_sent',
    watches: 'kestrel.example, any form',
    settings: { kind: 'form_sent', siteId, pathContains: '' },
    actions: [{ type: 'post_to_slack', channel: { id: 'C1', name: 'sales' } }],
    check: {
      state: 'failing',
      count: 4,
      action: 'post_to_slack',
      code: 'signed_out',
      detail: null,
    },
    thisMonth: 11,
    creditMicros: 0,
  }),
  createTracked({
    id: writeId(204),
    name: 'Reads the docs',
    isDetached: true,
    enabled: false,
    check: { state: 'off', since: '2026-12-12T09:00:00.000Z' },
    thisMonth: 0,
    creditMicros: 0,
  }),
];

export const hiringTracked = createTracked({
  id: writeId(205),
  name: 'Hires for automation',
  kind: 'job_posted',
  watches: 'Warm companies, jobs with controls engineer in the title',
  settings: {
    kind: 'job_posted',
    sheetId: listId,
    words: ['controls engineer'],
    lookIn: 'title',
  },
  monthlyLimitMicros: 100_000,
  actions: [],
  check: { state: 'limit_reached', credits: 10 },
  thisMonth: 100,
  creditMicros: 100_000,
});

export const fundingTracked = createTracked({
  id: writeId(206),
  name: 'Raises $5 million or more',
  kind: 'funding_raised',
  watches: 'Warm companies, rounds from $5 million',
  settings: { kind: 'funding_raised', sheetId: listId, amountFrom: 5_000_000 },
  monthlyLimitMicros: 250_000,
  actions: [],
  check: { state: 'no_credits' },
  thisMonth: 4,
  creditMicros: 40_000,
});

export const meetingTracked = createTracked({
  id: writeId(207),
  name: 'Books a meeting',
  kind: 'meeting',
  watches: 'Calendly, booked meetings',
  settings: { kind: 'meeting', change: 'booked' },
  actions: [],
  check: { state: 'watching', checkedAt: writeMoment(200) },
  thisMonth: 12,
  creditMicros: 0,
});

export const stoppedTracked = [hiringTracked, fundingTracked];

export function createTrackedList(signals = exampleTracked): TrackedSignals {
  return {
    inUse: signals.filter(({ enabled }) => enabled).length,
    creditMicros: signals.reduce((total, { creditMicros }) => total + creditMicros, 0),
    signals,
  };
}

const lookup = { priceMicros: 2000, exact: false, setUp: true };

export function createOptions(change: Partial<SignalOptions> = {}): SignalOptions {
  return {
    isSample: false,
    audiences: [{ id: writeId(601), name: 'Warm leads', platforms: [] }],
    find: {
      work_email: lookup,
      phone_number: { ...lookup, priceMicros: 10_000 },
      company_domain: lookup,
      job_title: lookup,
    },
    accounts: {
      slack: { state: 'connected', name: 'Kestrel Robotics', since: null },
      hubspot: { state: 'not_connected', name: null, since: null, readsCompanies: false },
    },
    ads: { state: 'connected' },
    webhooks: { setUp: true, allowsPrivate: false, signingSecret: null },
    plan: { left: 4347 },
    kinds: [
      { kind: 'page_viewed', needs: null, inUse: 1 },
      { kind: 'form_sent', needs: null, inUse: 0 },
      { kind: 'job_posted', needs: null, inUse: 0 },
      { kind: 'funding_raised', needs: null, inUse: 0 },
      { kind: 'technology_changed', needs: null, inUse: 0 },
      { kind: 'meeting', needs: null, inUse: 0 },
    ],
    sites: [{ id: siteId, domain: 'kestrel.example', lastVisitAt: writeMoment(2) }],
    lists: [
      {
        ...{ id: listId, name: 'Warm companies', live: false, leadCount: 120 },
        ...{ companyCount: 84, withoutWebsite: 3 },
      },
      {
        ...{ id: customersId, name: 'عملاؤنا', live: false, leadCount: 1900 },
        ...{ companyCount: 1240, withoutWebsite: 0 },
      },
      {
        ...{ id: liveListId, name: 'Fresh stores', live: true, leadCount: 60 },
        ...{ companyCount: 60, withoutWebsite: 0 },
      },
    ],
    workflows: [{ id: writeId(502), name: 'Reach new companies', enabled: true }],
    ...change,
  };
}

export const freshOptions = createOptions({
  kinds: [
    { kind: 'page_viewed', needs: 'website', inUse: 0 },
    { kind: 'form_sent', needs: 'website', inUse: 0 },
    { kind: 'job_posted', needs: 'list', inUse: 0 },
    { kind: 'funding_raised', needs: 'list', inUse: 0 },
    { kind: 'technology_changed', needs: 'list', inUse: 0 },
    { kind: 'meeting', needs: 'calendly', inUse: 0 },
  ],
  sites: [],
  lists: [],
  workflows: [],
  audiences: [],
});

const previewNames = [
  'Brightwater Cold',
  'Osprey Tile',
  'Pelican Freight',
  'Ardmore Paper',
  arabicCompany,
  'Quillon Pharma',
  'Corvane Motors',
  'Yarrow & Pine',
];

export function createPreview(change: Partial<SignalPreview> = {}): SignalPreview {
  return {
    days: 30,
    companyCount: previewNames.length,
    leftOutCount: 7,
    leftOut: { left_out: 7 },
    companies: previewNames.map((name, index) => ({
      name,
      domain: `company-${String(index)}.example`,
      happenedAt: writeMoment(60 * (index + 1)),
      facts: {
        kind: 'page_viewed',
        path: '/pricing',
        title: 'Pricing',
        times: index + 2,
        withinDays: 7,
      },
      heldFor: null,
    })),
    seen: { visits: 1204, companies: 61, checked: 0 },
    shutOut: null,
    cost: {
      lines: [{ output: 'work_email', count: 8, micros: 16_000, isExact: false }],
      totalMicros: 16_000,
    },
    ...change,
  };
}

export const shutOutPreview = createPreview({
  companyCount: 0,
  leftOutCount: 0,
  leftOut: {},
  companies: [],
  shutOut: {
    rule: 'times',
    most: 5,
    mostBy: 'Pelican Freight',
    companyCount: 38,
    relaxed: {
      settings: { kind: 'page_viewed', siteId, pathContains: '/pricing', times: 2, withinDays: 7 },
      leaveOutSheetIds: [],
    },
  },
  cost: { lines: [], totalMicros: 0 },
});
