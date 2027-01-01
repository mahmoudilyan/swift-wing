import { randomUUID } from 'node:crypto';
import {
  createSite,
  createTrackedSignal,
  deliverNextEvent,
  indexWorkspaceChanges,
  storeVisit,
} from '@swift-wing/database';
import type { CheckSite, CollectedEvent, SignalSettings, SiteCheck } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createAreaContext } from '../../tests/area-context.ts';
import { createWorkspace, importList, listNames, openDatabase } from '../../tests/open-lists.ts';
import type { AreaContext } from '../areas/area-activities.ts';
import { createSignalsActivities } from '../areas/signals-activities.ts';

const database = await openDatabase();
const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const nothing: Omit<SiteCheck, 'checkedAt' | 'state' | 'technologies'> = {
  ...{ countryHint: null, whatsapp: null, instagram: null },
  ...{
    emails: [],
    phones: [],
    tiktok: null,
    snapchat: null,
    commercialRegistration: null,
    productCount: null,
  },
};

type Answers = Record<string, SiteCheck['technologies'] | 'blocked' | 'fails' | 'refuses'>;

function openWorker(change: Partial<AreaContext> = {}) {
  const clock = { at: new Date() };
  const answers: Answers = {};
  const asked: string[] = [];
  const signals: string[] = [];
  const logged: string[] = [];
  const checkSite: CheckSite = (domain) => {
    asked.push(domain);
    const answer = answers[domain] ?? [];
    if (answer === 'fails') {
      return Promise.reject(new Error('The page broke'));
    }
    if (answer === 'refuses') {
      return Promise.resolve({
        ...{ state: 'waiting', network: 'salla', waitMs: 3 * minuteMs, isPaused: true },
        ...{ wasRefused: true, hasAnsweredOthers: false },
      });
    }
    const isBlocked = answer === 'blocked';
    return Promise.resolve({
      ...nothing,
      state: isBlocked ? 'blocked' : 'live',
      technologies: isBlocked ? [] : answer,
      checkedAt: clock.at,
    });
  };
  const context = createAreaContext({
    checkSite,
    database,
    log: (_level, message) => logged.push(message),
    now: () => clock.at,
    signalWithStart: (_workflow, { workflowId }) => {
      signals.push(workflowId);
      return Promise.resolve(true);
    },
    ...change,
  });
  const { maintenance } = createSignalsActivities(context);
  return {
    ...{ answers, asked, clock, logged, signals },
    recordVisits: () => maintenance?.['recordVisits']?.(),
    checkWebsites: () => maintenance?.['checkWebsites']?.(),
  };
}

async function track(
  workspaceId: string,
  { sheetId, settings }: { sheetId: string; settings: SignalSettings },
) {
  const created = await createTrackedSignal(database, {
    ...{ workspaceId, userId: 'user_1', findProblems: () => [] },
    signal: {
      ...{ requestId: randomUUID(), name: 'Signal', sheetId, settings },
      ...{
        restDays: 7,
        mostPerDay: 50,
        monthlyLimitMicros: null,
        leaveOutSheetIds: [],
        leaveOutCustomers: false,
      },
      actions: [{ type: 'find_email' }],
    },
  });
  expect(created.status).toBe('created');
}

async function countStarted(at: Date) {
  let total = 0;
  for (;;) {
    const event = await deliverNextEvent(database, { at });
    if (event.status === 'none') {
      return total;
    }
    total += event.status === 'delivered' ? event.started : 0;
  }
}

test('turns a finished visit into one lead and one workflow, and wakes the dispatcher', async () => {
  const worker = openWorker();
  const workspaceId = await createWorkspace(database);
  const site = await createSite(database, {
    ...{ workspaceId, userId: 'user_1', domain: 'acme.example', consent: 'always' },
  });
  if (site.status !== 'created') {
    throw new Error('No website');
  }
  const sheetId = await importList(database, {
    ...{ workspaceId, fields: ['name'], rows: [] },
  });
  const settings = { siteId: site.siteId, pathContains: '/pricing', times: 2, withinDays: 7 };
  await track(workspaceId, { sheetId, settings: { kind: 'page_viewed', ...settings } });

  const at = (minutes: number) => new Date(Date.now() + minutes * minuteMs);
  const visit = { workspaceId, siteId: site.siteId, visitorId: randomUUID() };
  const send = (event: CollectedEvent, minutes: number) =>
    storeVisit(database, { ...visit, events: [event], at: at(minutes) });
  await send({ id: randomUUID(), kind: 'form', path: '/contact', email: 'sara@noor.example' }, 1);
  for (const minutes of [2, 3]) {
    const page = { path: '/pricing', title: '', referrer: '', at: at(minutes).toISOString() };
    await send({ id: randomUUID(), kind: 'page', ...page }, minutes);
  }

  await worker.recordVisits();
  expect(worker.signals).toEqual([]);
  worker.clock.at = at(10);
  await Promise.all([worker.recordVisits(), worker.recordVisits()]);
  await worker.recordVisits();

  expect(worker.signals).toEqual(['automation-dispatcher']);
  expect(worker.logged).toEqual([]);
  expect(await listNames(database, workspaceId, sheetId)).toHaveLength(1);
  expect(await countStarted(at(10))).toBe(1);
});

test('asks each website once a week and acts on the tool that is new', async () => {
  const worker = openWorker();
  const workspaceId = await createWorkspace(database);
  const domains = Array.from({ length: 23 }, (_, index) => `store${String(index)}.example`);
  const sheetId = await importList(database, {
    workspaceId,
    fields: ['company', 'company_domain'],
    rows: domains.map((domain) => [domain, domain]),
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await track(workspaceId, {
    sheetId,
    settings: { kind: 'technology_changed', sheetId, technologies: ['zid'], change: 'any' },
  });
  const [first = '', second = '', third = ''] = domains;
  worker.answers[second] = 'blocked';
  worker.answers[third] = 'fails';

  await Promise.all([worker.checkWebsites(), worker.checkWebsites()]);
  await worker.checkWebsites();
  expect(worker.asked.toSorted()).toEqual(domains.toSorted());
  expect(worker.logged).toEqual(['A website could not be checked']);
  expect(worker.signals).toEqual([]);

  worker.clock.at = new Date(Date.now() + 8 * dayMs);
  for (const domain of [first, second, third]) {
    worker.answers[domain] = ['zid'];
  }
  await worker.checkWebsites();

  expect(worker.asked).toHaveLength(2 * domains.length);
  expect(worker.signals).toEqual(['automation-dispatcher']);
  expect(await countStarted(worker.clock.at)).toBe(1);
});

test('takes a request to slow down for no answer, and asks again when the pause is over', async () => {
  const worker = openWorker();
  const workspaceId = await createWorkspace(database);
  const domain = 'busy-store.example';
  const sheetId = await importList(database, {
    ...{ workspaceId, fields: ['company', 'company_domain'], rows: [['Busy', domain]] },
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await track(workspaceId, {
    sheetId,
    settings: { kind: 'technology_changed', sheetId, technologies: ['salla'], change: 'any' },
  });
  const askedFor = () => worker.asked.filter((asked) => asked === domain).length;
  worker.answers[domain] = ['salla'];
  await worker.checkWebsites();
  expect(askedFor()).toBe(1);

  worker.answers[domain] = 'refuses';
  worker.clock.at = new Date(Date.now() + 8 * dayMs);
  await worker.checkWebsites();
  await worker.checkWebsites();
  expect(askedFor()).toBe(2);
  worker.clock.at = new Date(worker.clock.at.getTime() + 4 * minuteMs);
  await worker.checkWebsites();
  expect(askedFor()).toBe(3);

  worker.answers[domain] = ['salla'];
  worker.clock.at = new Date(worker.clock.at.getTime() + 4 * minuteMs);
  await worker.checkWebsites();
  expect(askedFor()).toBe(4);
  expect(worker.signals).toEqual([]);
  expect(await countStarted(worker.clock.at)).toBe(0);
});
