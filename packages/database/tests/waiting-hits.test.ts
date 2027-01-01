import { randomUUID } from 'node:crypto';
import { trackedSignalsSchema } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  answerWaitingHits,
  changeTrackedSignal,
  deleteWorkspace,
  findCredits,
  indexWorkspaceChanges,
  listIntegrationUses,
  listTrackedSignals,
  listWaitingHits,
  listWaitingWorkspaces,
  markHitWrong,
  markSignedOut,
  readSignalFeed,
  recordHit,
  recordMeetingHits,
  restoreWorkspace,
  switchTrackedSignal,
} from '../src/index.ts';
import type { NewHit, WaitingHit } from '../src/index.ts';
import { connections, notices, signalHits, trackedSignals } from '../src/schema/index.ts';
import { openCalendly } from './calendly-fixture.ts';
import { connectHubspot } from './hubspot-fixture.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { after, dayMs, inMinutes, openSignalWorld, sendForm, start } from './signal-world.ts';

const database = await openTestDatabase();

async function openPlace(leads: readonly TestLead[] = []) {
  const world = await openSignalWorld(database, leads);
  const { workspaceId } = world;
  const listWaiting = (isAsking = true, at = inMinutes(60)) =>
    listWaitingHits(database, { workspaceId, isAsking, at, limit: 100 });
  return {
    ...world,
    listWaiting,
    trackForms: (change: Parameters<typeof world.trackForms>[0] = {}) =>
      world.trackForms({ leaveOutCustomers: true, ...change }),
    sendForm: (email: string, at = start) => world.visit(randomUUID(), [sendForm(email)], at),
    async answer(customers: readonly string[] = [], at = inMinutes(60)) {
      const waiting = await listWaiting();
      return answerWaitingHits(database, {
        ...{ workspaceId, at },
        answers: waiting.map(({ domain, email, hitId, signalId }) => ({
          ...{ hitId, signalId },
          isCustomer: [domain, email].some((key) => key !== null && customers.includes(key)),
        })),
      });
    },
    async postpone(hits: readonly WaitingHit[], askAgainAt: Date) {
      const answers = hits.map((hit) => ({ ...hit, isCustomer: null, askAgainAt }));
      return answerWaitingHits(database, { workspaceId, at: inMinutes(60), answers });
    },
    async markWrong(signalId: string) {
      const [hit] = await world.listHits(signalId);
      const marked = { workspaceId, userId: 'user_1', hitId: hit?.id ?? '', at: inMinutes(41) };
      expect(await markHitWrong(database, marked)).toEqual({ enrollmentIds: [], runIds: [] });
    },
    async readCheck(at = inMinutes(90)) {
      const tracked = await listTrackedSignals(database, { workspaceId, at });
      return trackedSignalsSchema.parse(tracked).signals.map(({ check }) => check);
    },
  };
}

type Place = Awaited<ReturnType<typeof openPlace>>;

async function readHolds(place: Place, signalId: string) {
  return (await place.listHits(signalId)).map(({ holdReason }) => holdReason);
}

test('a hit waits for HubSpot without a lead, a workflow or a charge', async () => {
  const place = await openPlace();
  const { signalId, workflowId } = await place.trackForms();
  await place.sendForm('sara@noor.example');

  expect(await place.recordAt(inMinutes(40))).toMatchObject({ recorded: 1, started: 0 });
  expect(await place.listHits(signalId)).toMatchObject([
    {
      ...{ holdReason: 'waiting_for_hubspot', waitingSince: inMinutes(40), creditMicros: 0 },
      ...{ eventId: null, rowId: null, companyDomain: 'noor.example' },
    },
  ]);
  expect(await place.listLeads()).toEqual([]);
  expect(await place.countStarted(workflowId)).toBe(0);
  expect(await listWaitingWorkspaces(database)).toContain(place.workspaceId);
  expect(await place.listWaiting()).toMatchObject([
    { email: 'sara@noor.example', domain: 'noor.example' },
  ]);
  const { hits } = await readSignalFeed(database, {
    ...{ workspaceId: place.workspaceId, userId: 'user_1', search: '', filters: ['held'] },
    ...{ limit: 10, offset: 0, at: inMinutes(41) },
  });
  expect(hits).toMatchObject([{ outcome: { state: 'held', reason: 'waiting_for_hubspot' } }]);
});

test('goes on for somebody who is no customer, and holds a customer back', async () => {
  const place = await openPlace();
  const { signalId, workflowId } = await place.trackForms();
  await place.sendForm('sara@noor.example');
  await place.sendForm('omar@pumps.example', inMinutes(1));
  await place.recordAt(inMinutes(40));

  expect(await place.answer(['pumps.example'])).toEqual({ started: 1, errors: [] });
  expect(await place.listHits(signalId)).toMatchObject([
    { holdReason: null, waitingSince: null, createdAt: inMinutes(60), happenedAt: start },
    { holdReason: 'customer', waitingSince: null, eventId: null, rowId: null, creditMicros: 0 },
  ]);
  expect(await place.listLeads()).toMatchObject([{ work_email: 'sara@noor.example' }]);
  expect(await place.countStarted(workflowId)).toBe(1);
  expect(await place.listWaiting()).toEqual([]);
  expect(await place.answer()).toEqual({ started: 0, errors: [] });
});

test('asks nothing about a hit that is held back anyway', async () => {
  const place = await openPlace();
  const { signalId } = await place.trackForms();
  await place.sendForm('ada@acme.example');
  await place.recordAt(inMinutes(40));
  expect(await readHolds(place, signalId)).toEqual(['own_company']);
  expect(await place.listWaiting()).toEqual([]);
});

test('rest and the daily limit count from the answer', async () => {
  const place = await openPlace();
  const { signalId } = await place.trackForms({ mostPerDay: 1 });
  await place.sendForm('sara@noor.example', start);
  await place.sendForm('omar@noor.example', inMinutes(1));
  await place.sendForm('bea@pumps.example', inMinutes(2));
  await place.recordAt(inMinutes(40));
  await place.answer([], after(2 * dayMs));
  const holds = await readHolds(place, signalId);
  expect(holds.toSorted()).toEqual(['daily_limit', null, 'resting']);
});

test('the same visit is not counted twice while its hit waits', async () => {
  const place = await openPlace();
  const { signalId } = await place.trackPages({ leaveOutCustomers: true }, 2);
  const visitorId = randomUUID();
  await place.visit(visitorId, [sendForm('sara@noor.example')]);
  await place.viewPricing(visitorId, 2);
  await place.recordAt(inMinutes(40));
  await place.viewPricing(visitorId, 1, inMinutes(50));
  await place.recordAt(inMinutes(100));
  expect(await readHolds(place, signalId)).toEqual(['waiting_for_hubspot']);
});

test('asks about the person in the list when only the company was seen', async () => {
  const place = await openPlace([
    { name: 'Sara', company: 'Noor', work_email: 'sara@noor.example' },
  ]);
  const { signalId } = await place.track(
    {
      ...{ kind: 'technology_changed', sheetId: place.sheetId },
      ...{ technologies: ['shopify'], change: 'any' },
    },
    { leaveOutCustomers: true },
  );
  await indexWorkspaceChanges(database, { workspaceId: place.workspaceId });
  const hit: NewHit = {
    ...{ workspaceId: place.workspaceId, signalId, dedupeKey: 'one', at: start, happenedAt: start },
    ...{ company: { domain: 'noor.example', name: '' }, person: null, source: 'website_check' },
    facts: { kind: 'technology_changed', technology: 'shopify', change: 'started' },
  };
  await database.transaction((transaction) => recordHit(transaction, hit));
  expect(await place.listWaiting()).toMatchObject([
    { email: 'sara@noor.example', domain: 'noor.example' },
  ]);
  await place.answer(['sara@noor.example']);
  expect(await readHolds(place, signalId)).toEqual(['customer']);
});

test('a meeting that is moved while it waits keeps its new start', async () => {
  const place = await openPlace();
  const calendly = await openCalendly(database, place.workspaceId);
  const { signalId } = await place.track(
    { kind: 'meeting', change: 'booked' },
    { leaveOutCustomers: true },
  );
  const record = () => recordMeetingHits(database, { at: inMinutes(1), limit: 10 });
  await calendly.hear({ inviteeId: 'one', email: 'noor@gmail.com' });
  await record();
  await calendly.hear({ inviteeId: 'two', movedFrom: 'one', startsAt: inMinutes(9000) });
  await record();
  expect(await place.listWaiting()).toMatchObject([{ email: 'noor@gmail.com', domain: null }]);
  await place.answer();
  expect(await place.listHits(signalId)).toMatchObject([
    { holdReason: null, facts: { startsAt: inMinutes(9000).toISOString() } },
  ]);
});

async function openJobPosts() {
  const place = await openPlace([{ company: 'Noor', work_email: 'sara@noor.example' }]);
  const { sheetId, workspaceId } = place;
  const { signalId } = await place.track(
    { kind: 'job_posted', sheetId, words: ['Buyer'], lookIn: 'title' },
    { leaveOutCustomers: true, monthlyLimitMicros: 100_000, restDays: 0 },
  );
  const post = (dedupeKey: string): NewHit => ({
    ...{ workspaceId, signalId, dedupeKey, at: start, happenedAt: start, source: 'job_post' },
    ...{ company: { domain: 'noor.example', name: 'Noor' }, person: null },
    facts: {
      ...{ kind: 'job_posted', title: 'Buyer', place: '', publishedOn: '2026-12-28' },
      link: 'https://jobs.example/1',
    },
  });
  return {
    ...{ place, signalId },
    record: (dedupeKey: string) =>
      database.transaction((transaction) => recordHit(transaction, post(dedupeKey))),
    spent: async () =>
      (await findCredits(database, { workspaceId, month: '2026-12-01' }))?.spentMicros,
  };
}

test('a paid signal is paid for once HubSpot has answered, and never for a customer', async () => {
  const { place, record, signalId, spent } = await openJobPosts();
  await record('one');
  expect(await spent()).toBe(0);
  await place.answer(['noor.example']);
  expect(await spent()).toBe(0);
  await record('two');
  await place.answer();
  expect(await spent()).toBe(1000);
  const charged = (await place.listHits(signalId)).map(({ creditMicros }) => creditMicros);
  expect(charged.toSorted()).toEqual([0, 1000]);
});

test('a hit marked as wrong while it waits adds nobody and starts nothing', async () => {
  const place = await openPlace();
  const { signalId, workflowId } = await place.trackForms({ mostPerDay: 1 });
  await place.sendForm('sara@noor.example');
  await place.recordAt(inMinutes(40));
  const asked = await place.listWaiting();
  await place.markWrong(signalId);

  expect(await place.listWaiting()).toEqual([]);
  expect(await listWaitingWorkspaces(database)).not.toContain(place.workspaceId);
  expect(await place.readCheck()).toMatchObject([{ waiting: 0 }]);
  const answers = asked.map((hit) => ({ ...hit, isCustomer: false }));
  const { workspaceId } = place;
  expect(await answerWaitingHits(database, { workspaceId, at: inMinutes(60), answers })).toEqual({
    started: 0,
    errors: [],
  });
  expect(await place.listHits(signalId)).toMatchObject([
    { holdReason: 'waiting_for_hubspot', waitingSince: null, wrongAt: inMinutes(41), rowId: null },
  ]);
  expect(await place.listLeads()).toEqual([]);
  expect(await place.countStarted(workflowId)).toBe(0);

  await place.sendForm('omar@noor.example', inMinutes(50));
  await place.recordAt(inMinutes(100));
  await place.answer([], inMinutes(110));
  const holds = await readHolds(place, signalId);
  expect(holds.toSorted()).toEqual([null, 'waiting_for_hubspot'].toSorted());
});

test('a paid hit marked as wrong while it waits costs nothing', async () => {
  const { place, record, signalId, spent } = await openJobPosts();
  await record('one');
  const asked = await place.listWaiting();
  await place.markWrong(signalId);
  await answerWaitingHits(database, {
    ...{ workspaceId: place.workspaceId, at: inMinutes(60) },
    answers: asked.map((hit) => ({ ...hit, isCustomer: false })),
  });
  expect(await spent()).toBe(0);
  expect(await place.listHits(signalId)).toMatchObject([{ creditMicros: 0, eventId: null }]);
});

test('a hit HubSpot refused is asked about later, and holds up no other', async () => {
  const place = await openPlace();
  const { signalId } = await place.trackForms();
  await place.sendForm('sara@noor.example');
  await place.sendForm('omar@pumps.example', inMinutes(1));
  await place.recordAt(inMinutes(40));
  const [first, second] = await place.listWaiting();
  await place.postpone(first === undefined ? [] : [first], inMinutes(120));

  expect(await place.listWaiting(true, inMinutes(119))).toEqual([second]);
  expect(await place.listWaiting(true, inMinutes(120))).toEqual([first, second]);
  expect(await readHolds(place, signalId)).toEqual(['waiting_for_hubspot', 'waiting_for_hubspot']);
  const own = eq(trackedSignals.id, signalId);
  await database.update(trackedSignals).set({ leaveOutCustomers: false }).where(own);
  expect(await place.listWaiting(false, inMinutes(61))).toEqual([first, second]);
  await database.update(trackedSignals).set({ leaveOutCustomers: true }).where(own);
  await place.markWrong(signalId);
  expect(await place.listWaiting(true, inMinutes(120))).toEqual([second]);
});

test('asks HubSpot only with an email that is one', async () => {
  const place = await openPlace([
    { name: 'Sara', company: 'Noor', work_email: 'ask sara @ noor.example' },
  ]);
  const { sheetId, workspaceId } = place;
  const { signalId } = await place.track(
    { kind: 'job_posted', sheetId, words: ['Buyer'], lookIn: 'title' },
    { leaveOutCustomers: true, monthlyLimitMicros: 100_000 },
  );
  await database.insert(signalHits).values({
    ...{ workspaceId, signalId, sheetId, dedupeKey: 'one', happenedAt: start, source: 'job_post' },
    ...{ companyDomain: 'noor.example', rowId: place.rowIds[0] ?? null, waitingSince: start },
    ...{ holdReason: 'waiting_for_hubspot' },
    facts: {
      ...{ kind: 'job_posted', title: 'Buyer', place: '', publishedOn: '2026-12-28' },
      link: 'https://jobs.example/1',
    },
  });
  await indexWorkspaceChanges(database, { workspaceId });
  expect(await place.listWaiting()).toMatchObject([{ email: null, domain: 'noor.example' }]);
});

test('says so when HubSpot is connected and has not answered for an hour', async () => {
  const place = await openPlace();
  await place.trackForms();
  await place.trackForms({ leaveOutCustomers: false });
  await connectHubspot(database, place.workspaceId);
  await place.sendForm('sara@noor.example');
  await place.sendForm('omar@pumps.example', inMinutes(1));
  await place.recordAt(inMinutes(40));
  expect(await place.readCheck(inMinutes(99))).not.toContainEqual(
    expect.objectContaining({ state: 'hubspot_silent' }),
  );
  const checks = await place.readCheck(inMinutes(100));
  expect(checks.filter(({ state }) => state === 'hubspot_silent')).toEqual([
    { state: 'hubspot_silent', waiting: 2 },
  ]);
  await place.answer();
  expect(await place.readCheck(inMinutes(101))).not.toContainEqual(
    expect.objectContaining({ state: 'hubspot_silent' }),
  );
});

test('a signal that is off drops what waits, and one that stopped asking goes on', async () => {
  const place = await openPlace();
  const off = await place.trackForms();
  const free = await place.trackForms();
  await place.sendForm('sara@noor.example');
  await place.recordAt(inMinutes(40));
  const change = (signalId: string, values: Partial<typeof trackedSignals.$inferInsert>) =>
    database.update(trackedSignals).set(values).where(eq(trackedSignals.id, signalId));
  await change(off.signalId, { enabledSince: null, disabledAt: inMinutes(50) });
  await change(free.signalId, { leaveOutCustomers: false });
  expect(await place.listWaiting()).toEqual([]);
  const waiting = await place.listWaiting(false);
  expect(waiting).toHaveLength(2);
  await answerWaitingHits(database, {
    ...{ workspaceId: place.workspaceId, at: inMinutes(60) },
    answers: waiting.map((hit) => ({ ...hit, isCustomer: null })),
  });
  expect(await place.listHits(off.signalId)).toEqual([]);
  expect(await readHolds(place, free.signalId)).toEqual([null]);
});

async function openRound() {
  const place = await openPlace([{ company: 'Noor', work_email: 'sara@noor.example' }]);
  const { sheetId, workspaceId } = place;
  const settings = { kind: 'funding_raised' as const, sheetId, amountFrom: null };
  const rules = { monthlyLimitMicros: 100_000, leaveOutCustomers: true, restDays: 0 };
  const { signalId } = await place.track(settings, rules);
  const hit: NewHit = {
    ...{ workspaceId, signalId, dedupeKey: 'one', at: start, happenedAt: start, source: 'news' },
    ...{ company: { domain: 'noor.example', name: 'Noor' }, person: null },
    facts: {
      ...{ kind: 'funding_raised', round: 'Seed', amount: 1_000_000, investors: [] },
      ...{ announcedOn: '2026-12-28', link: 'https://news.example/1' },
    },
  };
  await database.transaction((transaction) => recordHit(transaction, hit));
  const owner = { workspaceId, signalId, findProblems: () => [] };
  return {
    ...{ hit, place, signalId },
    askForMore: () =>
      changeTrackedSignal(database, {
        ...{ ...owner, userId: 'user_1' },
        signal: {
          ...{ ...rules, name: 'Rounds', sheetId, mostPerDay: 50, leaveOutSheetIds: [] },
          ...{ actions: [], settings: { ...settings, amountFrom: 50_000_000 } },
        },
      }),
    async switchOffAndOn() {
      await switchTrackedSignal(database, { ...owner, enabled: false });
      return switchTrackedSignal(database, { ...owner, enabled: true });
    },
  };
}

test.each([
  ['its settings changed', 'askForMore', 'saved'],
  ['it was switched off and on again', 'switchOffAndOn', 'switched'],
] as const)('drops what waits for a signal once %s', async (_, change, status) => {
  const round = await openRound();
  const { hit, place, signalId } = round;
  await connectHubspot(database, place.workspaceId);
  const asked = await place.listWaiting();
  expect(asked).toHaveLength(1);
  expect(await round[change]()).toMatchObject({ status });
  expect(await database.transaction((transaction) => recordHit(transaction, hit))).toEqual({
    status: 'too_early',
  });

  expect(await place.listWaiting()).toEqual([]);
  expect(await place.listWaiting(false)).toEqual(asked);
  const answers = asked.map((waiting) => ({ ...waiting, isCustomer: false }));
  const { workspaceId } = place;
  expect(await answerWaitingHits(database, { workspaceId, at: inMinutes(60), answers })).toEqual({
    started: 0,
    errors: [],
  });
  expect(await place.listHits(signalId)).toEqual([]);
  const credits = await findCredits(database, { workspaceId, month: '2026-12-01' });
  expect(credits?.spentMicros).toBe(0);
});

test('what waits stays as it is while the workspace is deleted, and goes on after that', async () => {
  const { place, record, signalId, spent } = await openJobPosts();
  const { workspaceId } = place;
  await record('one');
  await deleteWorkspace(database, { workspaceId, at: inMinutes(50) });
  expect(await listWaitingWorkspaces(database)).not.toContain(workspaceId);
  expect(await readHolds(place, signalId)).toEqual(['waiting_for_hubspot']);

  expect(await restoreWorkspace(database, workspaceId)).toBe('restored');
  expect(await listWaitingWorkspaces(database)).toContain(workspaceId);
  await place.answer();
  expect(await readHolds(place, signalId)).toEqual([null]);
  expect(await spent()).toBe(1000);
});

test('without an answer a hit goes on waiting', async () => {
  const place = await openPlace();
  const { signalId } = await place.trackForms();
  await place.sendForm('sara@noor.example');
  await place.recordAt(inMinutes(40));
  const answers = (await place.listWaiting()).map((hit) => ({ ...hit, isCustomer: null }));
  await answerWaitingHits(database, {
    ...{ workspaceId: place.workspaceId, at: inMinutes(60), answers },
  });
  expect(await readHolds(place, signalId)).toEqual(['waiting_for_hubspot']);
  const strange = await openPlace();
  await answerWaitingHits(database, {
    ...{ workspaceId: strange.workspaceId, at: inMinutes(60) },
    answers: answers.map((answer) => ({ ...answer, isCustomer: false })),
  });
  expect(await place.listHits(signalId)).toHaveLength(1);
  expect(await readHolds(place, signalId)).toEqual(['waiting_for_hubspot']);
});

test('says what keeps a signal from asking HubSpot, and what waits for it', async () => {
  const place = await openPlace();
  await place.trackForms();
  await place.sendForm('sara@noor.example');
  await place.recordAt(inMinutes(40));
  const state = 'hubspot_not_ready';
  const nothing = { since: null, waiting: 1 };
  expect(await place.readCheck()).toEqual([{ state, obstacle: 'not_connected', ...nothing }]);

  const connectionId = await connectHubspot(database, place.workspaceId, ['oauth']);
  expect(await place.readCheck()).toEqual([{ state, obstacle: 'needs_sign_in', ...nothing }]);

  await database.delete(connections).where(eq(connections.id, connectionId));
  const renewedId = await connectHubspot(database, place.workspaceId);
  expect(await place.readCheck()).not.toMatchObject([{ state }]);

  const at = inMinutes(70);
  await markSignedOut(database, { connectionId: renewedId, tokenVersion: 1, at });
  expect(await place.readCheck()).toEqual([
    { state, obstacle: 'signed_out', since: at.toISOString(), waiting: 1 },
  ]);
  const told = await database
    .select({ text: notices.text })
    .from(notices)
    .where(eq(notices.workspaceId, place.workspaceId));
  expect(told).toEqual([
    { text: 'Signals that leave out customers wait until you sign in again.' },
  ]);
});

test('names the signal among what uses HubSpot', async () => {
  const place = await openPlace();
  const { signalId } = await place.trackForms({ name: 'Contact form' });
  const { workspaceId } = place;
  expect((await listIntegrationUses(database, { workspaceId })).uses).toEqual([
    { integration: 'hubspot', kind: 'signal', id: signalId, name: 'Contact form' },
  ]);
});

test('only a hit that waits for HubSpot has a time since when it waits', async () => {
  const place = await openPlace();
  const { signalId } = await place.trackForms({ leaveOutCustomers: false });
  await place.sendForm('sara@noor.example');
  await place.recordAt(inMinutes(40));
  const wrong = database
    .update(signalHits)
    .set({ waitingSince: start })
    .where(eq(signalHits.signalId, signalId));
  await expect(wrong).rejects.toMatchObject({
    cause: { constraint: 'signal_hits_waiting_reason' },
  });
});
