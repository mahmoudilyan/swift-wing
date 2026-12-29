import { randomUUID } from 'node:crypto';
import type { CollectedEvent } from '@swift-wing/shared';
import { maximumEventsPerMonth } from '@swift-wing/shared';
import { and, asc, eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import {
  countMessage,
  countOtherHost,
  countUnnamedVisits,
  findCollectingSite,
  listNamedEvents,
  listSites,
  purgeCollectCounters,
  purgeSites,
  purgeVisits,
  storeVisit,
  takeFinishedVisits,
} from '../src/index.ts';
import {
  collectCounters,
  notices,
  siteEvents,
  siteOtherHosts,
  sites,
  siteVisitors,
  workspaces,
} from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSite } from './signal-fixture.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const start = new Date('2026-12-28T10:00:00.000Z');
const secondMs = 1000;
const minuteMs = 60 * secondMs;
const dayMs = 24 * 60 * minuteMs;
const after = (ms: number) => new Date(start.getTime() + ms);

beforeEach(async () => {
  await database.update(siteVisitors).set({ pendingSince: null });
});

async function openSite() {
  const { workspaceId } = await createSheetFixture(database);
  const siteId = await createSite(database, workspaceId);
  const visitorId = randomUUID();
  const send = (events: CollectedEvent[], at = start, visitor = visitorId) =>
    storeVisit(database, { workspaceId, siteId, visitorId: visitor, events, at });
  const readEvents = () =>
    database
      .select()
      .from(siteEvents)
      .where(eq(siteEvents.siteId, siteId))
      .orderBy(asc(siteEvents.occurredAt), asc(siteEvents.id));
  const readVisitor = async (visitor = visitorId) =>
    takeFirst(
      await database
        .select()
        .from(siteVisitors)
        .where(and(eq(siteVisitors.siteId, siteId), eq(siteVisitors.visitorId, visitor))),
    );
  return { workspaceId, siteId, visitorId, send, readEvents, readVisitor };
}

function view(path = '/pricing', at = start): Extract<CollectedEvent, { kind: 'page' }> {
  return {
    id: randomUUID(),
    kind: 'page',
    path,
    title: 'Pricing',
    referrer: 'https://search.example/find?q=secret',
    at: at.toISOString(),
  };
}

function form(email: string, change: { name?: string; company?: string } = {}): CollectedEvent {
  return { id: randomUUID(), kind: 'form', path: '/contact', email, ...change };
}

const identify = (email: string): CollectedEvent => ({ id: randomUUID(), kind: 'identify', email });
const take = (at: Date, limit = 100) =>
  database.transaction((transaction) => takeFinishedVisits(transaction, { at, limit }));

test('stores a page view once, however often it is repeated', async () => {
  const { send, readEvents, readVisitor } = await openSite();
  const event = view('/en/Pricing/?utm_source=mail&token=secret');

  const answers = await Promise.all(Array.from({ length: 8 }, () => send([event])));

  expect(answers.toSorted()).toEqual([...Array.from({ length: 7 }, () => 'nothing_new'), 'stored']);
  expect(await readEvents()).toMatchObject([
    {
      id: event.id,
      path: '/en/Pricing/?utm_source=mail',
      pageKey: '/pricing',
      referrer: 'https://search.example',
      startsVisit: true,
      companyDomain: null,
      occurredAt: start,
    },
  ]);
  expect(await send([event], after(dayMs))).toBe('nothing_new');
  expect(await readVisitor()).toMatchObject({ lastSeenAt: start, pendingSince: null });
});

test('the first page view of a website is worth one email, and no later one', async () => {
  const { siteId, send, workspaceId } = await openSite();
  const listNotices = () =>
    database.select().from(notices).where(eq(notices.workspaceId, workspaceId));
  await send([form('sara@noor.example')]);
  expect(await listNotices()).toEqual([]);

  await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      send([view('/', after(index))], after(index), randomUUID()),
    ),
  );
  await send([view('/', after(dayMs))], after(dayMs));

  expect(await listNotices()).toMatchObject([
    {
      kind: 'first_visit',
      subject: 'The first visit to acme.example came in',
      text: 'The code on acme.example works. Swiftwing counts its visits from now on.',
      path: `/settings/website-script?site=${siteId}`,
    },
  ]);
});

test('an event ID that another visitor used stores nothing and leaves no visitor', async () => {
  const { send, readEvents, siteId } = await openSite();
  const event = view();
  await send([event]);

  expect(await send([event], start, randomUUID())).toBe('nothing_new');
  expect(await readEvents()).toHaveLength(1);
  expect(await database.$count(siteVisitors, eq(siteVisitors.siteId, siteId))).toBe(1);
});

test('counts the same page once in 30 seconds, whatever its address looks like', async () => {
  const { send, readEvents } = await openSite();

  expect(await send([view('/pricing')])).toBe('stored');
  expect(await send([view('/ar/pricing/', after(20 * secondMs))], after(20 * secondMs))).toBe(
    'nothing_new',
  );
  expect(await send([view('/about', after(21 * secondMs))], after(21 * secondMs))).toBe('stored');
  expect(await send([view('/pricing', after(31 * secondMs))], after(31 * secondMs))).toBe('stored');
  const later = after(45 * minuteMs);
  expect(await send([view('/pricing', later)], later)).toBe('stored');

  const events = await readEvents();
  expect(events.map(({ startsVisit }) => startsVisit)).toEqual([true, false, false, true]);
});

test('trusts the time of a visitor only near the time of the server', async () => {
  const { send, readEvents } = await openSite();
  await send([view('/a', after(-9 * minuteMs)), view('/b', after(-11 * minuteMs))]);
  await send([view('/c', after(5 * minuteMs))]);

  const times = new Map((await readEvents()).map(({ occurredAt, path }) => [path, occurredAt]));
  expect(times.get('/a')).toEqual(after(-9 * minuteMs));
  expect(times.get('/b')).toEqual(start);
  expect(times.get('/c')).toEqual(start);
});

test('adds the seconds on a page to its view, and only ever more of them', async () => {
  const { send, readEvents } = await openSite();
  const event = view();
  await send([event]);
  const leave = (seconds: number): CollectedEvent => ({ id: event.id, kind: 'leave', seconds });

  expect(await send([leave(12)])).toBe('stored');
  expect(await send([leave(12)])).toBe('nothing_new');
  expect(await send([leave(5)])).toBe('nothing_new');
  expect(await send([leave(40)])).toBe('stored');
  expect(await send([leave(90)], start, randomUUID())).toBe('nothing_new');

  expect(await readEvents()).toMatchObject([{ seconds: 40 }]);
});

test('a work email names the visitor and the visits of the last 30 days', async () => {
  const { send, readEvents, readVisitor } = await openSite();
  await send([view('/old', after(-31 * dayMs))], after(-31 * dayMs));
  await send([view('/recent', after(-29 * dayMs))], after(-29 * dayMs));
  await send([view('/pricing')]);
  await send([form('sara@noor.example', { name: ' Sara ', company: 'Noor' })]);
  await send([view('/docs')]);

  const companies = (await readEvents()).map(({ companyDomain, path }) => [path, companyDomain]);
  expect(Object.fromEntries(companies)).toEqual({
    '/old': null,
    '/recent': 'noor.example',
    '/pricing': 'noor.example',
    '/contact': 'noor.example',
    '/docs': 'noor.example',
  });
  expect(await readVisitor()).toMatchObject({
    companyDomain: 'noor.example',
    email: 'sara@noor.example',
    personName: 'Sara',
    companyName: 'Noor',
    identifiedBy: 'form',
    pendingSince: start,
  });
});

test('a free mail address is a person without a company', async () => {
  const { send, readEvents, readVisitor } = await openSite();
  await send([view(), form('sara@gmail.com')]);

  expect((await readEvents()).map(({ companyDomain }) => companyDomain)).toEqual([null, null]);
  expect(await readVisitor()).toMatchObject({ email: 'sara@gmail.com', pendingSince: null });

  await send([form('sara@noor.example')], after(minuteMs));
  await send([form('sara@gmail.com')], after(2 * minuteMs));
  expect(await readVisitor()).toMatchObject({
    email: 'sara@noor.example',
    companyDomain: 'noor.example',
  });
});

test('another email never moves earlier visits to another company', async () => {
  const { send, readEvents } = await openSite();
  await send([view('/a'), identify('sara@noor.example')]);
  await send([identify('sara@noor.example')], after(minuteMs));
  await send([identify('omar@other.example'), view('/b', after(dayMs))], after(dayMs));

  const events = (await readEvents()).map(({ companyDomain, kind }) => [kind, companyDomain]);
  expect(events.toSorted()).toEqual([
    ['identify', 'noor.example'],
    ['identify', 'other.example'],
    ['page', 'noor.example'],
    ['page', 'other.example'],
  ]);
});

test('hands out a finished visit once, by site and company', async () => {
  const one = await openSite();
  const other = await openSite();
  const colleague = randomUUID();
  await one.send([view(), identify('sara@noor.example')]);
  await one.send([view(), identify('omar@noor.example')], after(minuteMs), colleague);
  await one.send([view()], start, randomUUID());
  await other.send([identify('lina@acme.example')]);

  expect(await take(after(4 * minuteMs))).toEqual([]);
  const found = await take(after(6 * minuteMs));
  const ofCompany = (siteId: string) => found.find((visit) => visit.siteId === siteId);
  expect(ofCompany(one.siteId)).toEqual({
    workspaceId: one.workspaceId,
    siteId: one.siteId,
    companyDomain: 'noor.example',
    visitorIds: [one.visitorId, colleague].toSorted(),
    since: start,
  });
  expect(ofCompany(other.siteId)).toMatchObject({ companyDomain: 'acme.example' });
  expect(await take(after(7 * minuteMs))).toEqual([]);
});

test('a visit that goes on is handed out after 30 minutes at the latest', async () => {
  const { send, siteId } = await openSite();
  await send([identify('sara@noor.example')]);
  for (const minutes of [4, 8, 12, 16, 20, 24, 28, 31]) {
    const at = after(minutes * minuteMs);
    await send([view(`/${String(minutes)}`, at)], at);
  }

  expect(await take(after(29 * minuteMs))).toEqual([]);
  expect(await take(after(32 * minuteMs))).toMatchObject([{ siteId }]);
  await send([view('/again', after(33 * minuteMs))], after(33 * minuteMs));
  expect(await take(after(39 * minuteMs))).toMatchObject([{ siteId, since: after(33 * minuteMs) }]);
});

test('two workers never get the same visit, and a failed one gives it back', async () => {
  const { send, siteId } = await openSite();
  await send([identify('sara@noor.example')]);
  const at = after(10 * minuteMs);

  const failed = database.transaction(async (transaction) => {
    expect(await takeFinishedVisits(transaction, { at, limit: 10 })).toHaveLength(1);
    expect(await take(at)).toEqual([]);
    throw new Error('The worker stopped');
  });
  await expect(failed).rejects.toThrow('The worker stopped');

  expect(await take(at)).toMatchObject([{ siteId }]);
});

test('hands out nothing of a deleted site or workspace', async () => {
  const site = await openSite();
  const workspace = await openSite();
  await site.send([identify('sara@noor.example')]);
  await workspace.send([identify('sara@noor.example')]);
  await database.update(sites).set({ deletedAt: start }).where(eq(sites.id, site.siteId));
  await database
    .update(workspaces)
    .set({ deletedAt: start })
    .where(eq(workspaces.id, workspace.workspaceId));

  expect(await take(after(dayMs))).toEqual([]);
});

test('reads the visits of every named company', async () => {
  const { send, siteId, workspaceId } = await openSite();
  await send([view('/pricing'), identify('sara@noor.example')]);
  await send([view('/docs')], after(minuteMs), randomUUID());
  const range = { siteId, since: after(-dayMs) };

  const events = await listNamedEvents(database, range);
  expect(events.map(({ kind, pageKey }) => [kind, pageKey]).toSorted()).toEqual([
    ['identify', null],
    ['page', '/pricing'],
  ]);
  expect(await listNamedEvents(database, { siteId, since: after(1) })).toEqual([]);
  expect(await countUnnamedVisits(database, { workspaceId, since: after(-dayMs) })).toBe(1);
});

test('stops storing at the limit of the month', async () => {
  const { send, siteId, workspaceId, readEvents } = await openSite();
  await send([view('/a')]);
  await database
    .update(collectCounters)
    .set({ count: maximumEventsPerMonth - 1 })
    .where(eq(collectCounters.siteId, siteId));

  expect(await send([view('/b'), view('/c')])).toBe('full');
  expect(await send([view('/d')])).toBe('stored');
  expect(await send([view('/e')])).toBe('full');
  expect(await readEvents()).toHaveLength(2);
  expect(await listSites(database, { workspaceId, at: start })).toMatchObject([{ isFull: true }]);
  const nextMonth = new Date('2027-01-01T00:00:00.000Z');
  expect(await send([view('/f', nextMonth)], nextMonth)).toBe('stored');
});

test('takes 60 events a minute from a visitor and 1,200 from a site', async () => {
  const { siteId, visitorId } = await openSite();
  const count = (visitor = visitorId, at = start) =>
    countMessage(database, { siteId, visitorId: visitor, at, events: 1 });

  const answers = await Promise.all(Array.from({ length: 70 }, () => count()));
  expect(answers.filter(Boolean)).toHaveLength(60);
  expect(await count(randomUUID())).toBe(true);
  expect(await count(visitorId, after(minuteMs))).toBe(true);

  const full = { siteId, visitorId: randomUUID(), at: start, events: 20 };
  const packed = await Promise.all(Array.from({ length: 7 }, () => countMessage(database, full)));
  expect(packed.filter(Boolean)).toHaveLength(3);
  await database
    .update(collectCounters)
    .set({ count: 1199 })
    .where(and(eq(collectCounters.siteId, siteId), eq(collectCounters.kind, 'site')));
  expect(await countMessage(database, { ...full, visitorId: randomUUID() })).toBe(false);
  expect(await count(randomUUID())).toBe(true);
  expect(await count(randomUUID())).toBe(false);
});

test('keeps nothing of an address or a form that belongs to one person alone', async () => {
  const { send, readEvents, readVisitor } = await openSite();
  const referrer = 'https://shop.example/reset-password/9f86d081884c7d659a2feaa0c55ad015';
  await send([
    { ...view('/reset/9f86d081884c7d659a2feaa0c55ad015'), referrer, title: 'Reset \u202Eetis\n' },
    form('sara@noor.example', { name: 'Sara\u202E\nAli', company: '\u2066\t' }),
  ]);

  const events = await readEvents();
  const page = events.find(({ kind }) => kind === 'page');
  expect(page).toMatchObject({
    ...{ path: '/reset/…', pageKey: '/reset/…', title: 'Reset etis' },
    referrer: 'https://shop.example',
  });
  expect(await readVisitor()).toMatchObject({ personName: 'Sara Ali', companyName: null });
});

test('counts other hosts, but not endlessly many', async () => {
  const { siteId } = await openSite();
  const see = (host: string, minute = 0) =>
    countOtherHost(database, { siteId, host, at: after(minute * minuteMs) });
  await see('copy.example');
  await see('copy.example', 1);
  for (let index = 0; index < 30; index += 1) {
    await see(`copy-${String(index)}.example`, 2);
  }

  const hosts = await database
    .select()
    .from(siteOtherHosts)
    .where(eq(siteOtherHosts.siteId, siteId));
  expect(hosts).toHaveLength(20);
  expect(hosts.find(({ host }) => host === 'copy.example')).toMatchObject({
    count: 2,
    lastSeenAt: after(minuteMs),
  });
});

test('finds a site by its key until it or its workspace is deleted', async () => {
  const { siteId, workspaceId } = await openSite();
  const [site] = await listSites(database, { workspaceId, at: start });
  const publicKey = site?.publicKey ?? '';

  expect(await findCollectingSite(database, publicKey)).toMatchObject({ siteId, workspaceId });
  expect(await findCollectingSite(database, `sw_${'a'.repeat(24)}`)).toBeUndefined();
  await database.update(workspaces).set({ deletedAt: start }).where(eq(workspaces.id, workspaceId));
  expect(await findCollectingSite(database, publicKey)).toBeUndefined();
});

test('forgets unnamed visitors after 30 days and visits after 90', async () => {
  const { send, siteId, readEvents } = await openSite();
  const named = randomUUID();
  await send([view('/unnamed', after(-31 * dayMs))], after(-31 * dayMs));
  const regular = randomUUID();
  await send([view('/regular-old', after(-31 * dayMs))], after(-31 * dayMs), regular);
  await send([view('/regular', after(-dayMs))], after(-dayMs), regular);
  await send([view('/old', after(-91 * dayMs))], after(-91 * dayMs), named);
  await send(
    [view('/named', after(-89 * dayMs)), identify('sara@noor.example')],
    after(-89 * dayMs),
    named,
  );
  await countMessage(database, { siteId, visitorId: named, at: after(-dayMs), events: 1 });
  await countOtherHost(database, { siteId, host: 'copy.example', at: after(-91 * dayMs) });

  await purgeVisits(database, {
    visitsBefore: after(-90 * dayMs),
    unnamedBefore: after(-30 * dayMs),
  });
  await purgeCollectCounters(database, {
    minutesBefore: after(-minuteMs),
    monthsBefore: after(-62 * dayMs),
  });

  const kept = (await readEvents()).map(({ kind, path }) => path ?? kind);
  expect(kept.toSorted()).toEqual(['/named', '/regular', 'identify']);
  const counters = await database
    .select()
    .from(collectCounters)
    .where(eq(collectCounters.siteId, siteId));
  expect(counters.map(({ kind, windowStart }) => [kind, windowStart.toISOString()])).toEqual([
    ['month', '2026-11-01T00:00:00.000Z'],
    ['month', '2026-12-01T00:00:00.000Z'],
  ]);
  expect(await database.$count(siteOtherHosts, eq(siteOtherHosts.siteId, siteId))).toBe(0);
});

test('removes a deleted site with everything it stored', async () => {
  const { send, siteId } = await openSite();
  const live = await openSite();
  await send([view(), identify('sara@noor.example')]);
  await database.update(sites).set({ deletedAt: start }).where(eq(sites.id, siteId));

  await purgeSites(database, { before: start });
  expect(await database.$count(sites, eq(sites.id, siteId))).toBe(1);
  await purgeSites(database, { before: after(1) });

  expect(await database.$count(sites, eq(sites.id, siteId))).toBe(0);
  expect(await database.$count(siteEvents, eq(siteEvents.siteId, siteId))).toBe(0);
  expect(await database.$count(sites, eq(sites.id, live.siteId))).toBe(1);
});
