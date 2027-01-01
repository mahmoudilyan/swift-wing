import { randomUUID } from 'node:crypto';
import { platforms, signalOptionsSchema, trackedSignalsSchema } from '@swift-wing/shared';
import type { Platform } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import {
  claimDataSource,
  claimSend,
  deleteList,
  deleteSite,
  indexWorkspaceChanges,
  listTrackedSignals,
  markSignedOut,
  purgeSignals,
  purgeSites,
  readSignalOptions,
  saveSend,
  saveSubscription,
} from '../src/index.ts';
import {
  fundingCompanies,
  notices,
  signalHits,
  siteChecks,
  sites,
  siteVisitors,
  trackedSignals,
} from '../src/schema/index.ts';
import {
  answerRun,
  createAutomation,
  define,
  deliverEvents,
  everyPlatform,
  make,
  openSteps,
  startLookups,
} from './automation-fixture.ts';
import { openCalendly } from './calendly-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSignal, newHit } from './signal-fixture.ts';
import { inMinutes, openSignalWorld, sendForm, start } from './signal-world.ts';

const database = await openTestDatabase();

beforeAll(async () => {
  await claimDataSource(database, { mode: 'live', at: new Date() });
});

beforeEach(async () => {
  await database.update(siteVisitors).set({ pendingSince: null });
});

type World = Awaited<ReturnType<typeof openSignalWorld>>;

async function readList({ workspaceId }: Pick<World, 'workspaceId'>, at = inMinutes(30)) {
  return trackedSignalsSchema.parse(await listTrackedSignals(database, { workspaceId, at }));
}

async function ownWorkflow({ signalId, workflowId }: { signalId: string; workflowId: string }) {
  await database.update(trackedSignals).set({ workflowId }).where(eq(trackedSignals.id, signalId));
}

test('lists what is tracked, with its workflow, its month and what it cost', async () => {
  const world = await openSignalWorld(database);
  const tracked = await world.trackForms({ restDays: 7 }, [make.find('phone_number')]);
  await ownWorkflow(tracked);
  await world.trackPages({ enabledSince: null, disabledAt: start });
  const visitorId = randomUUID();
  await world.visit(visitorId, [sendForm('sara@noor.example')]);
  await world.recordAt(inMinutes(10));
  await deliverEvents(database);
  await openSteps(database, tracked.workflowId);
  for (const runId of await startLookups(database, tracked.workflowId)) {
    await answerRun(database, { workspaceId: world.workspaceId, runId }, () => 'found');
  }
  await world.visit(visitorId, [sendForm('sara@noor.example', '/demo')], inMinutes(11));
  await world.recordAt(inMinutes(20));

  const { creditMicros, inUse, signals } = await readList(world, new Date());
  expect(inUse).toBe(1);
  expect(signals).toMatchObject([
    {
      kind: 'page_viewed',
      enabled: false,
      check: { state: 'off', since: start.toISOString() },
      workflow: null,
      creditMicros: 0,
    },
    {
      id: tracked.signalId,
      watches: 'acme.example, any form',
      listName: 'Leads',
      enabled: true,
      workflow: { id: tracked.workflowId, enabled: true },
    },
  ]);
  expect((await readList(world)).signals[1]).toMatchObject({ thisMonth: 1, heldThisMonth: 1 });
  expect(creditMicros).toBeGreaterThan(0);
  expect(signals[1]?.creditMicros).toBe(creditMicros);
  expect((await readList(await openSignalWorld(database))).signals).toEqual([]);
});

test('says whether the website script works, and when the site or the list is gone', async () => {
  const world = await openSignalWorld(database);
  const { siteId, workspaceId, sheetId } = world;
  await world.trackForms();
  const readCheck = async () => (await readList(world)).signals[0]?.check;
  expect(await readCheck()).toEqual({ state: 'waiting_for_script' });

  await database.update(sites).set({ lastVisitAt: start }).where(eq(sites.id, siteId));
  expect(await readCheck()).toEqual({ state: 'live', lastVisitAt: start.toISOString() });

  await deleteList(database, { workspaceId, sheetId });
  expect(await readCheck()).toEqual({ state: 'list_deleted' });
  await deleteSite(database, { workspaceId, siteId, at: start });
  expect(await readCheck()).toEqual({ state: 'site_deleted' });
});

test('says which step keeps failing and how often', async () => {
  const world = await openSignalWorld(database);
  const { workflowId } = await world.trackForms({}, [make.webhook()]);
  for (const name of ['noor', 'river']) {
    await world.visit(randomUUID(), [sendForm(`sara@${name}.example`)]);
  }
  await world.recordAt(inMinutes(10));
  await deliverEvents(database);
  const at = new Date();
  for (const opened of await openSteps(database, workflowId)) {
    const stepResultId = opened.kind === 'send' ? opened.stepResultId : '';
    const options = { at, platformsSetUp: everyPlatform, canSign: true };
    const claimed = await claimSend(database, { stepResultId, ...options });
    await saveSend(database, {
      ...{ at, stepResultId, sendId: claimed.kind === 'send' ? claimed.sendId : '' },
      answer: { status: 'refused', httpStatus: 404, verdict: { kind: 'fail', code: 'refused' } },
    });
  }

  expect((await readList(world)).signals[0]?.check).toEqual({
    ...{ state: 'failing', count: 2, action: 'call_webhook', code: 'refused', detail: null },
  });
  expect((await readList(world, inMinutes(40 * 24 * 60))).signals[0]?.check).toEqual({
    state: 'waiting_for_script',
  });
});

test('says how many websites of the list were checked, and when', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, {
    workspaceId,
    fields: ['company_domain'],
    leads: [
      { company_domain: 'one-check.example' },
      { company_domain: 'two-check.example' },
      { company_domain: 'salla.sa' },
    ],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await createSignal(database, {
    ...{ workspaceId, sheetId, name: 'Zid', createdBy: 'user_1', enabledSince: start },
    kind: 'technology_changed',
    settings: { kind: 'technology_changed', sheetId, technologies: ['zid'], change: 'any' },
  });
  const readCheck = async () => (await readList({ workspaceId })).signals[0]?.check;
  expect(await readCheck()).toEqual({ state: 'checking', done: 0, total: 2 });
  const check = { state: 'live' as const, nextCheckAt: start };
  await database
    .insert(siteChecks)
    .values({ ...check, domain: 'one-check.example', checkedAt: start });
  expect(await readCheck()).toEqual({ state: 'checking', done: 1, total: 2 });
  await database
    .insert(siteChecks)
    .values({ ...check, domain: 'two-check.example', checkedAt: inMinutes(5) });
  expect(await readCheck()).toEqual({ state: 'checked', at: inMinutes(5).toISOString() });
});

test('says how many companies of the list were searched in the news, and when', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, {
    workspaceId,
    fields: ['company_domain'],
    leads: [{ company_domain: 'one-news.example' }, { company_domain: 'two-news.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await createSignal(database, {
    ...{ workspaceId, sheetId, name: 'Raised', createdBy: 'user_1', enabledSince: start },
    ...{ kind: 'funding_raised', monthlyLimitMicros: 100_000 },
    settings: { kind: 'funding_raised', sheetId, amountFrom: null },
  });
  const readCheck = async () => (await readList({ workspaceId })).signals[0]?.check;
  expect(await readCheck()).toEqual({ state: 'checking', done: 0, total: 2 });
  await database.insert(fundingCompanies).values([
    { domain: 'one-news.example', searchedAt: start },
    { domain: 'two-news.example', searchedAt: null },
  ]);
  expect(await readCheck()).toEqual({ state: 'checking', done: 1, total: 2 });
  await database.update(fundingCompanies).set({ searchedAt: inMinutes(5) });
  expect(await readCheck()).toEqual({ state: 'checked', at: inMinutes(5).toISOString() });
});

async function readOptions(workspaceId: string, platformsSetUp: readonly Platform[] = platforms) {
  return signalOptionsSchema.parse(
    await readSignalOptions(database, {
      ...{ workspaceId, platformsSetUp, at: start, signingSecret: null },
      webhooks: { setUp: true, allowsPrivate: false },
    }),
  );
}

test('offers what a signal can watch, where companies go and what can be started', async () => {
  const empty = await readOptions(await createWorkspace(database));
  expect(empty.kinds).toEqual([
    { kind: 'page_viewed', needs: 'website', inUse: 0 },
    { kind: 'form_sent', needs: 'website', inUse: 0 },
    { kind: 'job_posted', needs: 'list', inUse: 0 },
    { kind: 'funding_raised', needs: 'list', inUse: 0 },
    { kind: 'technology_changed', needs: 'list', inUse: 0 },
    { kind: 'meeting', needs: 'calendly', inUse: 0 },
  ]);

  const world = await openSignalWorld(database, [
    { name: 'Sara', company: 'Noor', work_email: 'sara@noor.example' },
  ]);
  const { workspaceId } = world;
  await createLeadList(database, {
    ...{ workspaceId, name: 'Stores', fields: ['company_domain'] },
    leads: [{ company_domain: 'noor.example' }, { company_domain: 'noor.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await ownWorkflow(await world.trackForms());
  const { workflowId } = await createAutomation(database, {
    ...{ workspaceId, name: 'Any signal', isOn: false },
    definition: define({ type: 'signal_happens', sheetId: null, signalId: null }, [make.wait()]),
  });
  await createAutomation(database, {
    workspaceId,
    definition: define({ type: 'by_hand', sheetId: null }, [make.wait()]),
  });

  const options = await readOptions(workspaceId);
  expect(options.kinds).toMatchObject([
    { needs: null, inUse: 0 },
    { needs: null, inUse: 1 },
    { needs: null, inUse: 0 },
    { needs: null, inUse: 0 },
    { needs: null, inUse: 0 },
    { needs: 'calendly', inUse: 0 },
  ]);
  expect(options.sites).toMatchObject([{ domain: 'acme.example', lastVisitAt: null }]);
  expect(options.lists).toMatchObject([
    { name: 'Leads', live: false, companyCount: 0 },
    { name: 'Stores', live: false, companyCount: 1, withoutWebsite: 0 },
  ]);
  expect(options.workflows).toEqual([{ id: workflowId, name: 'Any signal', enabled: false }]);
});

test('a meeting signal needs an account and says how Calendly is doing', async () => {
  const world = await openSignalWorld(database);
  const { workspaceId } = world;
  const readNeed = async (platformsSetUp?: readonly Platform[]) => {
    const { kinds } = await readOptions(workspaceId, platformsSetUp);
    return kinds.find(({ kind }) => kind === 'meeting')?.needs;
  };
  const readCheck = async () => (await readList(world)).signals[0]?.check;
  await world.track({ kind: 'meeting', change: 'any' });
  expect(await readNeed()).toBe('calendly');
  expect(await readNeed([])).toBe('server');
  expect(await readCheck()).toEqual({ state: 'account_missing' });

  const { connectionId, subscriptionId } = await openCalendly(database, workspaceId);
  expect(await readNeed()).toBeNull();
  expect(await readCheck()).toEqual({ state: 'watching', checkedAt: null });
  await saveSubscription(database, subscriptionId, {
    ...{ externalId: 'subscription', reads: 'user', heardUntil: inMinutes(20) },
  });
  expect(await readCheck()).toEqual({
    ...{ state: 'watching', checkedAt: inMinutes(20).toISOString() },
  });
  await saveSubscription(database, subscriptionId, { refusedAt: inMinutes(25) });
  expect(await readCheck()).toEqual({ state: 'account_refused' });
  await markSignedOut(database, { connectionId, tokenVersion: 1, at: inMinutes(26) });
  expect(await readCheck()).toEqual({
    ...{ state: 'account_signed_out', since: inMinutes(26).toISOString() },
  });
  expect(
    await database.select().from(notices).where(eq(notices.workspaceId, workspaceId)),
  ).toMatchObject([{ subject: 'Calendly signed you out' }]);
});

test('forgets old hits, and signals that were deleted a while ago', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  const deleted = await world.trackForms({ enabledSince: null, deletedAt: start });
  const { workspaceId } = world;
  await database.insert(signalHits).values([
    { ...newHit({ workspaceId, signalId }), dedupeKey: 'old', createdAt: start },
    { ...newHit({ workspaceId, signalId }), dedupeKey: 'new', createdAt: inMinutes(10) },
    { ...newHit({ workspaceId, signalId: deleted.signalId }), createdAt: inMinutes(10) },
  ]);
  await purgeSignals(database, { deletedBefore: start, hitsBefore: start });
  expect(await database.$count(signalHits, eq(signalHits.workspaceId, workspaceId))).toBe(3);

  await purgeSignals(database, { deletedBefore: inMinutes(1), hitsBefore: inMinutes(1) });
  expect((await world.listHits(signalId)).map(({ dedupeKey }) => dedupeKey)).toEqual(['new']);
  const left = await database
    .select({ id: trackedSignals.id })
    .from(trackedSignals)
    .where(eq(trackedSignals.workspaceId, workspaceId));
  expect(left).toEqual([{ id: signalId }]);
});

test('keeps what happened on a removed website, and forgets its visitors', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  await world.visit(randomUUID(), [sendForm('sara@noor.example')]);
  await world.recordAt(inMinutes(10));
  const { siteId, workspaceId } = world;
  await deleteSite(database, { workspaceId, siteId, at: start });

  await purgeSites(database, { before: inMinutes(1) });
  expect(await world.listHits(signalId)).toHaveLength(1);
  expect((await readList(world)).signals).toMatchObject([
    { id: signalId, check: { state: 'site_deleted' } },
  ]);
  expect(await database.$count(siteVisitors, eq(siteVisitors.siteId, siteId))).toBe(0);

  await database.delete(trackedSignals).where(eq(trackedSignals.id, signalId));
  await purgeSites(database, { before: inMinutes(1) });
  expect(await database.$count(sites, eq(sites.id, siteId))).toBe(0);
});
