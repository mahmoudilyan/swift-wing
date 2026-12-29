import { randomUUID } from 'node:crypto';
import type { SignalFilter, WorkflowStep } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import {
  claimDataSource,
  claimSend,
  deleteList,
  findSignalHit,
  listLatestSignals,
  markHitWrong,
  markSignalsSeen,
  readSignalFeed,
  saveSend,
  switchWorkflow,
} from '../src/index.ts';
import type { SendAnswer } from '../src/index.ts';
import { siteEvents, sites, siteVisitors } from '../src/schema/index.ts';
import {
  answerRun,
  deliverEvents,
  everyPlatform,
  listEnrollments,
  make,
  openSteps,
  startLookups,
} from './automation-fixture.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import {
  after,
  dayMs,
  inMinutes,
  openSignalWorld,
  sendForm,
  start,
  viewPage,
} from './signal-world.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const userId = 'user_1';
const sent: SendAnswer = { status: 'sent', verdict: { kind: 'pass', outcome: 'sent' } };
const refused: SendAnswer = {
  status: 'refused',
  httpStatus: 500,
  verdict: { kind: 'fail', code: 'refused', detail: { httpStatus: 500 } },
};

type World = Awaited<ReturnType<typeof openSignalWorld>>;
type FeedChange = { search?: string; filters?: SignalFilter[]; limit?: number; offset?: number };

beforeAll(async () => {
  await claimDataSource(database, { mode: 'live', at: new Date() });
});

beforeEach(async () => {
  await database.update(siteVisitors).set({ pendingSince: null });
});

function readFeed({ workspaceId }: Pick<World, 'workspaceId'>, change: FeedChange = {}) {
  return readSignalFeed(database, {
    ...{ workspaceId, userId, search: '', filters: [], limit: 50, offset: 0 },
    at: inMinutes(20),
    ...change,
  });
}

async function readOutcomes(world: World) {
  return (await readFeed(world)).hits.map(({ outcome }) => outcome);
}

async function openForms(steps: WorkflowStep[], emails = ['sara@noor.example']) {
  const world = await openSignalWorld(database);
  const { signalId, workflowId } = await world.trackForms({}, steps);
  for (const email of emails) {
    await world.visit(randomUUID(), [sendForm(email)]);
  }
  await world.recordAt(inMinutes(10));
  const { workspaceId } = world;
  const [hit] = await world.listHits(signalId);
  const hitId = hit?.id ?? '';
  return {
    ...{ world, workspaceId, signalId, workflowId, hitId },
    readDetail: () => findSignalHit(database, { workspaceId, userId, hitId }),
    markWrong: () => markHitWrong(database, { workspaceId, userId, hitId, at: inMinutes(15) }),
    open: async () => {
      await deliverEvents(database);
      return openSteps(database, workflowId);
    },
    answer: async (answer: SendAnswer) => {
      await deliverEvents(database);
      const opened = takeFirst(await openSteps(database, workflowId));
      const stepResultId = opened.kind === 'send' ? opened.stepResultId : '';
      const options = { at: new Date(), platformsSetUp: everyPlatform, canSign: true };
      const claimed = await claimSend(database, { stepResultId, ...options });
      const sendId = claimed.kind === 'send' ? claimed.sendId : '';
      await saveSend(database, { answer, at: new Date(), sendId, stepResultId });
    },
  };
}

test('tells how far the workflow of a signal got, from the workflow itself', async () => {
  const { answer, open, readDetail, world, workflowId } = await openForms([make.webhook()]);
  expect(await readOutcomes(world)).toEqual([{ state: 'running', action: null, results: [] }]);

  await deliverEvents(database);
  expect(await readOutcomes(world)).toEqual([{ state: 'running', action: null, results: [] }]);

  await open();
  expect(await readOutcomes(world)).toEqual([
    { state: 'running', action: 'call_webhook', results: [] },
  ]);
  expect((await readDetail())?.steps).toMatchObject([
    { action: 'call_webhook', state: 'running', workflow: { id: workflowId } },
  ]);

  await answer(sent);
  expect(await readOutcomes(world)).toEqual([{ state: 'done', results: ['webhook_called'] }]);
  expect((await readDetail())?.steps).toMatchObject([
    { action: 'call_webhook', state: 'done', result: 'webhook_called' },
  ]);
});

test('names the step that failed and why', async () => {
  const { answer, readDetail, world } = await openForms([make.webhook()]);
  await answer(refused);

  const failure = { action: 'call_webhook', code: 'refused', detail: { httpStatus: 500 } };
  expect(await readOutcomes(world)).toEqual([{ state: 'failed', results: [], ...failure }]);
  expect((await readDetail())?.steps).toMatchObject([{ state: 'failed', ...failure }]);
});

test('says what a lookup found and what it cost', async () => {
  const { open, readDetail, workflowId, workspaceId, world } = await openForms([
    make.find('phone_number'),
  ]);
  await open();
  expect(await readOutcomes(world)).toEqual([
    { state: 'running', action: 'find_phone', results: [] },
  ]);
  for (const runId of await startLookups(database, workflowId)) {
    await answerRun(database, { workspaceId, runId }, () => 'found');
  }
  await openSteps(database, workflowId);

  expect(await readOutcomes(world)).toEqual([{ state: 'done', results: ['phone_found'] }]);
  const detail = await readDetail();
  expect(detail?.steps).toMatchObject([
    { action: 'find_phone', state: 'done', result: 'phone_found' },
  ]);
  expect(detail?.creditMicros).toBeGreaterThan(0);
});

test('says when there was nothing left to look up', async () => {
  const { open, readDetail, world } = await openForms([make.find('work_email')]);
  await open();
  expect(await readOutcomes(world)).toEqual([{ state: 'done', results: ['had_email'] }]);
  expect((await readDetail())?.steps).toMatchObject([
    { action: 'find_email', state: 'done', result: 'had_email' },
  ]);
});

test('says when nothing was started: only watched, held back, or already on its way', async () => {
  const world = await openSignalWorld(database);
  const forms = await world.trackForms({ restDays: 0 });
  const visitorId = randomUUID();
  await world.visit(visitorId, [sendForm('sara@noor.example')]);
  await world.recordAt(inMinutes(10));
  await deliverEvents(database);
  await world.visit(visitorId, [sendForm('sara@noor.example', '/demo')], inMinutes(60));
  await world.recordAt(inMinutes(70));
  await deliverEvents(database);
  expect(await listEnrollments(database, forms.workflowId)).toHaveLength(1);
  expect((await readOutcomes(world)).at(0)).toEqual({ state: 'held', reason: 'resting' });

  const quiet = await openSignalWorld(database);
  const { workflowId } = await quiet.trackForms();
  await switchWorkflow(database, {
    ...{ workspaceId: quiet.workspaceId, workflowId, enabled: false },
    findProblems: () => [],
  });
  await quiet.visit(randomUUID(), [sendForm('sara@noor.example')]);
  await quiet.recordAt(inMinutes(10));
  await deliverEvents(database);
  expect(await readOutcomes(quiet)).toEqual([{ state: 'watching' }]);
});

test('finds, filters, counts and pages the signals of one workspace', async () => {
  const { answer, world } = await openForms([make.webhook()]);
  await answer(sent);
  await world.trackPages({ enabledSince: after(-dayMs) }, 2);
  const omar = randomUUID();
  await world.visit(omar, [sendForm('omar@100-percent.example')], inMinutes(1));
  await world.viewPricing(omar, 2, inMinutes(2));
  await world.viewPricing(randomUUID(), 1, inMinutes(3));
  await world.recordAt(inMinutes(20));
  const other = await openForms([make.webhook()]);

  const all = await readFeed(world);
  expect(all).toMatchObject({ total: 3, thisMonth: 3, matching: 3, unnamedVisits: 1 });
  expect(all.counts).toMatchObject({ form: 3, script: 0, done: 1, running: 2, held: 0 });
  expect(all.hits.map(({ company }) => company?.domain)).not.toContain(other.hitId);
  expect(all.hits.map(({ happenedAt }) => happenedAt)).toEqual(
    all.hits
      .map(({ happenedAt }) => happenedAt)
      .toSorted()
      .reverse(),
  );

  const found = async (change: FeedChange) => {
    const { hits, matching } = await readFeed(world, change);
    return [matching, ...hits.map(({ company }) => company?.domain)];
  };
  expect(await found({ search: 'NOOR.ex' })).toEqual([1, 'noor.example']);
  expect(await found({ search: '0-p' })).toHaveLength(3);
  expect(await found({ search: '0%p' })).toEqual([0]);
  expect(await found({ search: '0_p' })).toEqual([0]);
  expect(await found({ filters: ['done'] })).toEqual([1, 'noor.example']);
  expect(await found({ filters: ['done', 'running', 'form'] })).toHaveLength(4);
  expect(await found({ filters: ['done', 'website_check'] })).toEqual([0]);
  expect(await found({ limit: 1, offset: 2 })).toEqual([3, 'noor.example']);
  expect((await readFeed(world, { search: 'noor.ex' })).counts).toMatchObject({
    form: 1,
    running: 0,
  });
});

test('tells the story of a page signal, and nobody of another workspace can read it', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackPages({}, 2);
  const visitorId = randomUUID();
  await world.visit(visitorId, [
    viewPage('/', start, 'https://www.google.com/search'),
    sendForm('sara@noor.example'),
  ]);
  await world.viewPricing(visitorId, 2, inMinutes(1));
  await world.recordAt(inMinutes(10));
  const [hit] = await world.listHits(signalId);
  const reference = { workspaceId: world.workspaceId, userId, hitId: hit?.id ?? '' };

  expect(await findSignalHit(database, reference)).toMatchObject({
    hit: {
      company: { name: 'Noor Store', domain: 'noor.example' },
      person: { name: 'Sara Ali', email: 'sara@noor.example' },
      signal: { id: signalId, name: 'Pricing', kind: 'page_viewed' },
      lead: { listId: world.sheetId, leadId: hit?.rowId },
    },
    visits: [
      { path: '/pricing', isCounted: true },
      { path: '/pricing', isCounted: true },
    ],
    listName: 'Leads',
  });
  const stranger = await openSignalWorld(database);
  const theirs = { ...reference, workspaceId: stranger.workspaceId };
  expect(await findSignalHit(database, theirs)).toBeUndefined();
  expect(await markHitWrong(database, { ...theirs, at: start })).toBeUndefined();
  expect((await readFeed(stranger)).total).toBe(0);

  await deleteList(database, { workspaceId: world.workspaceId, sheetId: world.sheetId });
  expect(await findSignalHit(database, reference)).toMatchObject({
    hit: { lead: null },
    listName: null,
  });
});

test('tells the visit that led to a form', async () => {
  const world = await openSignalWorld(database);
  const { signalId } = await world.trackForms();
  const visitorId = randomUUID();
  await world.visit(visitorId, [viewPage('/pricing', start, 'https://www.google.com/search')]);
  await world.visit(visitorId, [sendForm('sara@noor.example')], inMinutes(1));
  await world.recordAt(inMinutes(10));
  const [hit] = await world.listHits(signalId);

  expect(
    await findSignalHit(database, {
      ...{ workspaceId: world.workspaceId, userId, hitId: hit?.id ?? '' },
    }),
  ).toMatchObject({
    visits: [
      { path: '/pricing', isCounted: false },
      { path: '/contact', isCounted: true },
    ],
    cameFrom: 'google.com',
  });
});

test('a wrong company stops what has not run yet, also when marked twice', async () => {
  const { markWrong, open, readDetail, workflowId, world } = await openForms([make.webhook()]);
  await open();
  const [enrollment] = await listEnrollments(database, workflowId);

  expect(await markWrong()).toEqual({ enrollmentIds: [enrollment?.id], runIds: [] });
  expect(await markWrong()).toEqual({ enrollmentIds: [], runIds: [] });
  expect(await listEnrollments(database, workflowId)).toMatchObject([{ status: 'cancelled' }]);
  expect(await readOutcomes(world)).toEqual([{ state: 'wrong' }]);
  expect((await readDetail())?.hit.outcome).toEqual({ state: 'wrong' });
});

test('a wrong company ends the lookup it waits for', async () => {
  const { markWrong, open, workflowId } = await openForms([make.find('phone_number')]);
  await open();
  const runIds = await startLookups(database, workflowId);
  expect(runIds).toHaveLength(1);
  expect(await markWrong()).toMatchObject({ runIds });
});

test('a company marked wrong before its workflow starts never starts it', async () => {
  const { hitId, markWrong, workflowId, workspaceId } = await openForms([make.webhook()]);
  const marking = await database.transaction(async (transaction) => {
    const work = markHitWrong(transaction, { workspaceId, userId, hitId, at: start });
    await work;
    const delivery = deliverEvents(database);
    await waitForLockWaits(database, 1);
    return { delivery };
  });
  await marking.delivery;
  expect(await listEnrollments(database, workflowId)).toEqual([]);
  expect(await markWrong()).toEqual({ enrollmentIds: [], runIds: [] });
});

test('marks what is new since a person last looked', async () => {
  const { workspaceId, world } = await openForms([make.webhook()]);
  const readNew = async (viewer = userId) => {
    const { hits } = await readSignalFeed(database, {
      ...{ workspaceId, userId: viewer, search: '', filters: [], limit: 50, offset: 0 },
      at: inMinutes(20),
    });
    return hits.map(({ isNew }) => isNew);
  };
  expect(await readNew()).toEqual([false]);
  await markSignalsSeen(database, { workspaceId, userId, at: inMinutes(12) });
  await markSignalsSeen(database, { workspaceId, userId, at: inMinutes(1) });
  await markSignalsSeen(database, { workspaceId, userId: 'user_2', at: inMinutes(60) });
  await world.visit(randomUUID(), [sendForm('omar@river.example')], inMinutes(13));
  await world.recordAt(inMinutes(20));

  expect(await readNew()).toEqual([true, false]);
  expect(await readNew('user_2')).toEqual([false, false]);
});

test('gives the latest signal of a lead, without the wrong ones', async () => {
  const { markWrong, world, workspaceId, hitId, signalId } = await openForms([make.webhook()]);
  const [hit] = await world.listHits(signalId);
  const rowIds = [hit?.rowId ?? ''];
  const request = { workspaceId, sheetId: world.sheetId, rowIds };
  expect(await listLatestSignals(database, request)).toMatchObject([
    { rowId: rowIds[0], hitId, facts: { kind: 'form_sent', path: '/contact' } },
  ]);
  await markWrong();
  expect(await listLatestSignals(database, request)).toEqual([]);
});

test('notices a website that is silent for longer than usual', async () => {
  const world = await openSignalWorld(database);
  const { siteId, workspaceId } = world;
  const visitorId = randomUUID();
  await world.visit(visitorId, [viewPage('/', start)]);
  await database.insert(siteEvents).values(
    Array.from({ length: 30 }, (_, index) => ({
      ...{ siteId, workspaceId, visitorId, id: randomUUID(), kind: 'page' as const },
      ...{ path: '/', pageKey: '/', startsVisit: true },
      occurredAt: inMinutes(-20 * (index + 1)),
    })),
  );
  await database.update(sites).set({ lastVisitAt: start }).where(eq(sites.id, siteId));
  const readSilent = async (minutes: number) => {
    const request = { workspaceId, userId, search: '', filters: [], limit: 1, offset: 0 };
    return (await readSignalFeed(database, { ...request, at: inMinutes(minutes) })).silentSites;
  };

  expect(await readSilent(90)).toEqual([]);
  expect(await readSilent(180)).toEqual([
    { id: siteId, domain: 'acme.example', lastVisitAt: start.toISOString(), usualMinutes: 20 },
  ]);
});
