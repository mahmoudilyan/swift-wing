import { randomUUID } from 'node:crypto';
import { signalHitDetailSchema, trackedSignalsSchema } from '@swift-wing/shared';
import type { SignalFacts, SignalSettings } from '@swift-wing/shared';
import { asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  deleteList,
  deleteWorkspace,
  findCredits,
  findSignalHit,
  indexWorkspaceChanges,
  listCheckableSignals,
  listTrackedSignals,
  lockCredits,
  lockSignalsInOrder,
  recordHit,
  setMonthlyAllowance,
} from '../src/index.ts';
import type { NewHit } from '../src/index.ts';
import { signalHits, trackedSignals, workspaces } from '../src/schema/index.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSignal, createSite } from './signal-fixture.ts';
import { after, dayMs, start } from './signal-world.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const month = '2026-12-01';
const nextMonth = after(5 * dayMs);

type Paid = Extract<SignalSettings, { kind: 'funding_raised' | 'job_posted' }>;
type Watch = Partial<typeof trackedSignals.$inferInsert> & { kind?: Paid['kind'] };
type Place = { workspaceId: string; sheetId: string };

const factsOf: Record<Paid['kind'], SignalFacts> = {
  job_posted: {
    ...{ kind: 'job_posted', title: 'Buyer', place: 'Riyadh' },
    ...{ link: 'https://jobs.example/1', publishedOn: '2026-12-28' },
  },
  funding_raised: {
    ...{ kind: 'funding_raised', round: 'Series B', amount: null },
    ...{ announcedOn: '2026-12-20', investors: [], link: null },
  },
};

function describeSettings(kind: Paid['kind'], sheetId: string): Paid {
  return kind === 'job_posted'
    ? { kind, sheetId, words: ['Buyer'], lookIn: 'title' }
    : { kind, sheetId, amountFrom: null };
}

function watch({ workspaceId, sheetId }: Place, { kind = 'job_posted', ...change }: Watch = {}) {
  return createSignal(database, {
    ...{ workspaceId, sheetId, kind, name: 'Hiring', createdBy: 'user_1', enabledSince: start },
    ...{ settings: describeSettings(kind, sheetId), restDays: 0, monthlyLimitMicros: 100_000 },
    ...change,
  });
}

async function createStores(workspaceId: string, companies = 1) {
  const { sheetId } = await createLeadList(database, {
    workspaceId,
    fields: ['company', 'company_domain'],
    leads: Array.from({ length: companies }, (_, index) => ({
      company: `Store ${String(index)}`,
      company_domain: `store${String(index)}.example`,
    })),
  });
  await indexWorkspaceChanges(database, { workspaceId });
  return { workspaceId, sheetId };
}

async function openPlace(allowanceMicros: number | null, companies?: number) {
  return createStores(await createWorkspace(database, allowanceMicros), companies);
}

type Found = { workspaceId: string; signalId: string; kind?: Paid['kind'] } & Partial<
  Pick<NewHit, 'at' | 'dedupeKey'>
> & { domain?: string };

function describeHit(found: Found): NewHit {
  const { at = start, dedupeKey = randomUUID(), domain = 'store0.example' } = found;
  const { kind = 'job_posted', signalId, workspaceId } = found;
  return {
    ...{ at, dedupeKey, happenedAt: at, signalId, workspaceId },
    company: { domain, name: '' },
    person: null,
    facts: factsOf[kind],
    source: kind === 'job_posted' ? 'job_post' : 'news',
  };
}

function find(found: Found) {
  return database.transaction((transaction) => recordHit(transaction, describeHit(found)));
}

function readMoney(workspaceId: string, inMonth = month) {
  return findCredits(database, { workspaceId, month: inMonth });
}

function listCharges(signalId: string) {
  return database
    .select({ holdReason: signalHits.holdReason, creditMicros: signalHits.creditMicros })
    .from(signalHits)
    .where(eq(signalHits.signalId, signalId))
    .orderBy(asc(signalHits.createdAt), asc(signalHits.id));
}

test('a job post costs 1 credit and a funding round 10, each once however often it is found', async () => {
  const place = await openPlace(100_000);
  const { workspaceId } = place;
  const hiring = await watch(place);
  const funding = await watch(place, { kind: 'funding_raised' });
  const post = { workspaceId, signalId: hiring, dedupeKey: 'post' };
  const round = {
    workspaceId,
    signalId: funding,
    dedupeKey: 'round',
    kind: 'funding_raised',
  } as const;

  const found = await Promise.all([post, round, post, round, post, round].map((hit) => find(hit)));

  expect(found.filter(({ status }) => status === 'recorded')).toHaveLength(2);
  expect(found.filter(({ status }) => status === 'repeated')).toHaveLength(4);
  expect(await listCharges(hiring)).toEqual([{ holdReason: null, creditMicros: 1000 }]);
  expect(await listCharges(funding)).toEqual([{ holdReason: null, creditMicros: 10_000 }]);
  expect(await readMoney(workspaceId)).toMatchObject({
    spentMicros: 11_000,
    reservedMicros: 0,
    signalSpentMicros: 11_000,
    searchSpentMicros: 0,
  });
});

test('a signal that is held back costs nothing', async () => {
  const place = await openPlace(100_000);
  const { workspaceId } = place;
  const signalId = await watch(place, { restDays: 7 });

  await find({ workspaceId, signalId });
  expect(await find({ workspaceId, signalId })).toMatchObject({ holdReason: 'resting' });

  expect(await listCharges(signalId)).toEqual([
    { holdReason: null, creditMicros: 1000 },
    { holdReason: 'resting', creditMicros: 0 },
  ]);
  expect(await readMoney(workspaceId)).toMatchObject({ spentMicros: 1000 });
});

test('a signal of the workspace itself costs nothing', async () => {
  const { workspaceId, sheetId } = await openPlace(0);
  const meetings = await createSignal(database, {
    ...{ workspaceId, sheetId, name: 'Meetings', createdBy: 'user_1', enabledSince: start },
    ...{ kind: 'meeting', settings: { kind: 'meeting', change: 'booked' } },
  });

  const recorded = await database.transaction((transaction) =>
    recordHit(transaction, {
      ...describeHit({ workspaceId, signalId: meetings }),
      company: { domain: 'noor.example', name: 'Noor' },
      person: { name: 'Sara', email: 'sara@noor.example' },
      facts: {
        ...{ kind: 'meeting', change: 'booked', meetingType: 'Intro call' },
        startsAt: '2026-12-29T09:00:00.000Z',
      },
      source: 'calendly',
    }),
  );

  expect(recorded).toMatchObject({ status: 'recorded', holdReason: null });
  expect(await listCharges(meetings)).toEqual([{ holdReason: null, creditMicros: 0 }]);
  expect(await readMoney(workspaceId)).toMatchObject({ spentMicros: 0 });
  expect(await listRowsByField(database, sheetId)).toHaveLength(2);
});

test('stops at the limit of the month, and goes on in the next one or after it is raised', async () => {
  const place = await openPlace(null);
  const { workspaceId } = place;
  const signalId = await watch(place, { kind: 'funding_raised', monthlyLimitMicros: 25_000 });
  const round = { workspaceId, signalId, kind: 'funding_raised' } as const;
  const reasons = [];
  for (const at of [1, 2, 3, 4].map((ms) => after(ms))) {
    reasons.push(await find({ ...round, at }));
  }
  expect(reasons).toMatchObject([
    { holdReason: null },
    { holdReason: null },
    { holdReason: 'monthly_limit', eventId: null },
    { holdReason: 'monthly_limit' },
  ]);
  expect(await readMoney(workspaceId)).toMatchObject({ signalSpentMicros: 20_000 });

  expect(await find({ ...round, at: nextMonth })).toMatchObject({ holdReason: null });
  expect(await readMoney(workspaceId, '2027-01-01')).toMatchObject({ signalSpentMicros: 10_000 });
  await database
    .update(trackedSignals)
    .set({ monthlyLimitMicros: 30_000 })
    .where(eq(trackedSignals.id, signalId));
  expect(await find({ ...round, at: after(5) })).toMatchObject({ holdReason: null });
});

test('without credits it is saved, held back and free, until credits are added', async () => {
  const place = await openPlace(1500);
  const { workspaceId } = place;
  const signalId = await watch(place);

  await find({ workspaceId, signalId });
  expect(await find({ workspaceId, signalId })).toMatchObject({
    status: 'recorded',
    holdReason: 'no_credits',
  });
  expect(await readMoney(workspaceId)).toMatchObject({ spentMicros: 1000 });

  await setMonthlyAllowance(database, { workspaceId, micros: 5000, at: start });
  expect(await find({ workspaceId, signalId })).toMatchObject({ holdReason: null });
});

test('many workers never spend more than the limit or the credits', async () => {
  const limited = await openPlace(null, 30);
  const poor = await openPlace(7500, 30);
  const signals = [
    { ...limited, signalId: await watch(limited, { monthlyLimitMicros: 5000 }) },
    { ...poor, signalId: await watch(poor) },
    { ...poor, signalId: await watch(poor) },
  ];

  await Promise.all(
    signals.flatMap(({ signalId, workspaceId }) =>
      Array.from({ length: 15 }, (_, index) =>
        find({ workspaceId, signalId, domain: `store${String(index)}.example` }),
      ),
    ),
  );

  expect(await readMoney(limited.workspaceId)).toMatchObject({ signalSpentMicros: 5000 });
  expect(await readMoney(poor.workspaceId)).toMatchObject({ signalSpentMicros: 7000 });
  const [first, ...others] = await Promise.all(
    signals.map(({ signalId }) => listCharges(signalId)),
  );
  expect(first?.filter(({ holdReason }) => holdReason === 'monthly_limit')).toHaveLength(10);
  expect(others.flat().filter(({ holdReason }) => holdReason === 'no_credits')).toHaveLength(23);
});

test('workers that record for many signals at once never wait for each other in a circle', async () => {
  const places = await Promise.all([openPlace(null), openPlace(null), openPlace(null)]);
  const others = await Promise.all(places.map(({ workspaceId }) => createStores(workspaceId)));
  const watchAll = (lists: readonly Place[]) =>
    Promise.all(lists.map(async (list) => ({ ...list, signalId: await watch(list) })));
  const signals = await watchAll(places);
  const otherSignals = await watchAll(others);
  const recordAll = (order: typeof signals) =>
    database.transaction(async (transaction) => {
      const signalIds = order.map(({ signalId }) => signalId);
      await lockSignalsInOrder(transaction, { signalIds, at: start });
      for (const { signalId, workspaceId } of order) {
        await recordHit(transaction, describeHit({ workspaceId, signalId }));
      }
    });

  await Promise.all([
    ...Array.from({ length: 6 }, () => [
      recordAll(signals),
      recordAll(otherSignals.toReversed()),
    ]).flat(),
    ...signals.map(({ signalId, workspaceId }) => find({ workspaceId, signalId })),
    ...places.flatMap(({ workspaceId }) =>
      [100_000, 200_000].map((micros) =>
        setMonthlyAllowance(database, { workspaceId, micros, at: start }),
      ),
    ),
  ]);

  for (const { workspaceId } of places) {
    expect(await readMoney(workspaceId)).toMatchObject({ signalSpentMicros: 13_000 });
  }
});

test('a change of the allowance waits for the workspace before it takes the credits', async () => {
  const { workspaceId } = await openPlace(1000);

  const { changed } = await database.transaction(async (transaction) => {
    await transaction
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for('no key update');
    const waiting = setMonthlyAllowance(database, { workspaceId, micros: 9000, at: start });
    await waitForLockWaits(database, 1);
    expect(await lockCredits(transaction, { workspaceId, month })).toMatchObject({
      allowanceMicros: 1000,
    });
    return { changed: waiting };
  });

  expect(await changed).toEqual([workspaceId]);
});

test('lists the signals that may be checked now', async () => {
  const rich = await openPlace(null);
  const poor = await openPlace(900);
  const running = await watch(rich);
  const off = await watch(rich, { enabledSince: null });
  const full = await watch(rich, { monthlyLimitMicros: 1000 });
  const broke = await watch(poor);
  await find({ workspaceId: rich.workspaceId, signalId: full });
  const list = async (kind: Paid['kind'] | 'page_viewed', at = start) =>
    (await listCheckableSignals(database, { kind, at })).map(({ signalId }) => signalId);

  const found = await list('job_posted');
  expect(found).toContain(running);
  for (const signalId of [off, full, broke]) {
    expect(found).not.toContain(signalId);
  }
  expect(await list('job_posted', nextMonth)).toEqual(expect.arrayContaining([running, full]));
  await setMonthlyAllowance(database, { workspaceId: poor.workspaceId, micros: 1000, at: start });
  expect(await list('job_posted')).toContain(broke);
  expect(await list('funding_raised')).not.toContain(running);

  await deleteList(database, rich);
  await deleteWorkspace(database, { workspaceId: poor.workspaceId, at: start });
  const left = await list('job_posted');
  expect(left).not.toContain(running);
  expect(left).not.toContain(broke);
});

test('checks no signal whose hits that wait for HubSpot need all it has left', async () => {
  const rich = await openPlace(null);
  const poor = await openPlace(1999);
  const asking = { leaveOutCustomers: true, monthlyLimitMicros: 2000 };
  const full = await watch(rich, asking);
  const half = await watch(rich, asking);
  const broke = await watch(poor, asking);
  await find({ workspaceId: rich.workspaceId, signalId: full });
  await find({ workspaceId: rich.workspaceId, signalId: full });
  await find({ workspaceId: rich.workspaceId, signalId: half });
  await find({ workspaceId: poor.workspaceId, signalId: broke });
  for (const at of [start, nextMonth]) {
    const checkable = await listCheckableSignals(database, { kind: 'job_posted', at });
    const found = checkable.map(({ signalId }) => signalId);
    expect(found).toContain(half);
    expect(found).not.toContain(full);
    expect(found).not.toContain(broke);
  }
});

test('a free signal may be checked without credits', async () => {
  const { workspaceId, sheetId } = await openPlace(0);
  const siteId = await createSite(database, workspaceId);
  const signalId = await createSignal(database, {
    ...{ workspaceId, sheetId, siteId, name: 'Forms', createdBy: 'user_1', enabledSince: start },
    ...{ kind: 'form_sent', settings: { kind: 'form_sent', siteId, pathContains: '' } },
  });

  const [free] = (await listCheckableSignals(database, { kind: 'form_sent', at: start })).filter(
    (signal) => signal.signalId === signalId,
  );
  expect(free).toMatchObject({ workspaceId, sheetId, enabledSince: start });
});

test('says in the list whether a signal watches, reached its limit or has no credits', async () => {
  const place = await openPlace(3000);
  const { workspaceId } = place;
  const signalId = await watch(place, { monthlyLimitMicros: 2000 });
  const read = async (at = start) => {
    const list = trackedSignalsSchema.parse(
      await listTrackedSignals(database, { workspaceId, at }),
    );
    return takeFirst(list.signals);
  };
  expect(await read()).toMatchObject({
    monthlyLimitMicros: 2000,
    creditMicros: 0,
    check: { state: 'watching', checkedAt: null },
  });

  await find({ workspaceId, signalId });
  await find({ workspaceId, signalId });
  expect(await read()).toMatchObject({
    creditMicros: 2000,
    check: { state: 'limit_reached', credits: 0.2 },
  });
  expect(await read(nextMonth)).toMatchObject({ creditMicros: 0, check: { state: 'watching' } });

  await setMonthlyAllowance(database, { workspaceId, micros: 2500, at: start });
  const other = await watch(place, { monthlyLimitMicros: 100_000 });
  expect(await read()).toMatchObject({ id: other, check: { state: 'no_credits' } });
  await database
    .update(trackedSignals)
    .set({ enabledSince: null, disabledAt: start })
    .where(eq(trackedSignals.id, other));
  expect(await read()).toMatchObject({ check: { state: 'off' } });
});

test('the story of a signal says what the signal itself cost', async () => {
  const place = await openPlace(null);
  const { workspaceId } = place;
  const signalId = await watch(place);
  const recorded = await find({ workspaceId, signalId });
  const hitId = recorded.status === 'recorded' ? recorded.hitId : '';

  const detail = signalHitDetailSchema.parse(
    await findSignalHit(database, { workspaceId, userId: 'user_1', hitId }),
  );

  expect(detail).toMatchObject({ creditMicros: 1000, visits: [], cameFrom: null });
});
