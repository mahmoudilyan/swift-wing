import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  findUsage,
  listAttempts,
  recoverLookup,
  releaseLookup,
  settleLookup,
} from '../src/index.ts';
import type { LookupAnswer } from '../src/index.ts';
import { lookups, runs } from '../src/schema/index.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { december, found, january, readMoney, startRunningRun } from './running-run.ts';
import type { RunningRun } from './running-run.ts';
import { createSheetFixture } from './sheet-fixture.ts';

const database = await openTestDatabase();

const noAnswer = { status: 'unknown', failureReason: 'timeout', tregCallId: 'call-1' } as const;

function startRunning(options?: Parameters<typeof startRunningRun>[1]) {
  return startRunningRun(database, options);
}

function money(run: RunningRun) {
  return readMoney(database, run);
}

function usage({ workspaceId }: RunningRun) {
  return findUsage(database, { workspaceId, at: december });
}

function recover(
  { workspaceId, runId }: RunningRun,
  lookupId: string,
  answer: LookupAnswer = found,
) {
  return recoverLookup(database, { workspaceId, runId, lookupId, answer });
}

async function readLookup(lookupId: string) {
  const [lookup] = await database.select().from(lookups).where(eq(lookups.id, lookupId));
  return lookup;
}

async function attemptsOf(run: RunningRun, rowIndex: number) {
  const rows = await listAttempts(database, { ...run, rowId: run.rowIdAt(rowIndex) });
  return rows.map(({ attempt }) => attempt);
}

async function reserveAll(run: RunningRun) {
  return Promise.all(run.rowIds.map((_, index) => run.reserve(index)));
}

test('500 parallel reservations never exceed the spending limit', async () => {
  const run = await startRunning({ rowCount: 500, spendingLimitMicros: 1_000_000 });
  const reservations = await reserveAll(run);
  const sent = reservations.filter((reservation) => reservation.kind === 'send');
  expect(sent).toHaveLength(142);
  expect(reservations.filter(({ kind }) => kind === 'no_room')).toHaveLength(358);
  expect(await money(run)).toEqual({ reservedMicros: 994_000, spentMicros: 0, costMicros: 0 });
});

test('totals match the lookups once everything is settled', async () => {
  const run = await startRunning({ rowCount: 500, spendingLimitMicros: 1_000_000 });
  const sent = (await reserveAll(run)).flatMap((reservation, rowIndex) =>
    reservation.kind === 'send' ? [{ rowIndex, lookupId: reservation.lookupId }] : [],
  );
  expect(sent).toHaveLength(142);

  const settled = await Promise.all(
    sent.map(({ rowIndex, lookupId }, index) =>
      run.settle(
        rowIndex,
        lookupId,
        index % 2 === 0 ? found : { status: 'not_found', costMicros: 0 },
      ),
    ),
  );

  expect(settled.every(Boolean)).toBe(true);
  expect(await money(run)).toEqual({
    reservedMicros: 0,
    spentMicros: 497_000,
    costMicros: 497_000,
  });
});

test('100 rows with the same input make one lookup', async () => {
  const run = await startRunning({ rowCount: 100 });
  const request = { inputHash: 'same' };
  const reservations = await Promise.all(run.rowIds.map((_, index) => run.reserve(index, request)));
  const [first, ...others] = reservations.flatMap((reservation, rowIndex) =>
    reservation.kind === 'send' ? [{ rowIndex, lookupId: reservation.lookupId }] : [],
  );
  if (first === undefined) {
    throw new Error('No row sent the lookup');
  }
  expect(others).toEqual([]);
  expect(reservations.filter(({ kind }) => kind === 'wait')).toHaveLength(99);

  expect(await run.settle(first.rowIndex, first.lookupId)).toBe(true);

  const waiting = run.rowIds.map((_, index) => index).filter((index) => index !== first.rowIndex);
  const answers = await Promise.all(waiting.map((index) => run.reserve(index, request)));
  expect(answers).toEqual(waiting.map(() => ({ kind: 'closed', lookupId: first.lookupId })));
  const attempts = await Promise.all(waiting.map((index) => attemptsOf(run, index)));
  expect(attempts.flat()).toHaveLength(99);
  expect(attempts.flat().every(({ reused }) => reused)).toBe(true);
  expect(await attemptsOf(run, first.rowIndex)).toMatchObject([
    { lookupId: first.lookupId, reused: false, outcome: null },
  ]);
  expect(await money(run)).toEqual({ reservedMicros: 0, spentMicros: 7000, costMicros: 7000 });
});

test('20 parallel settlements count once', async () => {
  const run = await startRunning();
  const lookupId = await run.send(0);

  const results = await Promise.all(Array.from({ length: 20 }, () => run.settle(0, lookupId)));

  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await money(run)).toEqual({ reservedMicros: 0, spentMicros: 7000, costMicros: 7000 });
  expect(await usage(run)).toMatchObject({ reservedMicros: 0, spentMicros: 7000 });
});

test('saves the answer with the lookup', async () => {
  const run = await startRunning();
  const lookupId = await run.send(0);
  const answer = {
    ...found,
    verification: 'verified',
    servedVia: 'provider',
    tregCallId: 'call-2',
  } as const;

  expect(await run.settle(0, lookupId, answer)).toBe(true);

  const lookup = await readLookup(lookupId);
  expect(lookup?.finishedAt).toBeInstanceOf(Date);
  expect(lookup).toMatchObject({
    ...answer,
    costSource: 'treg',
    reservedMicros: 0,
    failureReason: null,
    ownerRowId: run.rowIdAt(0),
    usageMonth: '2026-12-01',
  });
});

test('a crashed row finds its own lookup', async () => {
  const run = await startRunning({ spendingLimitMicros: 7000 });
  const lookupId = await run.send(0);

  expect(await run.reserve(0)).toEqual({ kind: 'repeat', lookupId });
  await run.stop();

  expect(await run.reserve(0)).toEqual({ kind: 'repeat', lookupId });
  expect(await run.reserve(1)).toEqual({ kind: 'run_not_running' });
  expect(await money(run)).toMatchObject({ reservedMicros: 7000, spentMicros: 0 });
});

test('only the owning row can settle or release', async () => {
  const run = await startRunning();
  const lookupId = await run.send(0);
  const before = await readLookup(lookupId);

  expect(await run.settle(1, lookupId)).toBe(false);
  expect(await run.release(1, lookupId)).toBe(false);

  expect(await readLookup(lookupId)).toEqual(before);
  expect(await money(run)).toEqual({ reservedMicros: 7000, spentMicros: 0, costMicros: 0 });
});

test('an unknown charge keeps the full price', async () => {
  const run = await startRunning();
  const request = { inputHash: 'same' };
  const lookupId = await run.send(0, request);

  expect(await run.settle(0, lookupId, noAnswer)).toBe(true);

  expect(await readLookup(lookupId)).toMatchObject({
    ...noAnswer,
    costMicros: 7000,
    costSource: 'assumed',
  });
  expect(await money(run)).toEqual({ reservedMicros: 0, spentMicros: 7000, costMicros: 7000 });
  expect(await run.reserve(0, request)).toEqual({ kind: 'closed', lookupId });
  expect(await run.reserve(1, request)).toEqual({ kind: 'closed', lookupId });
  expect(await run.reserve(0, { ...request, pass: 2 })).toMatchObject({ kind: 'send' });
});

test('buys a failed lookup again only in a later pass', async () => {
  const run = await startRunning();
  const request = { inputHash: 'same' };
  const lookupId = await run.send(0, request);
  await run.settle(0, lookupId, { status: 'failed', costMicros: 0, failureReason: 'timeout' });

  expect(await run.reserve(1, request)).toEqual({ kind: 'closed', lookupId });
  expect(await run.reserve(1, { ...request, pass: 2 })).toMatchObject({ kind: 'send' });
});

test.each(['found', 'not_found'] as const)('reuses a %s answer in a later pass', async (status) => {
  const run = await startRunning();
  const lookupId = await run.send(0);
  await run.settle(0, lookupId, { status, costMicros: 7000 });

  expect(await run.reserve(0, { pass: 2 })).toEqual({ kind: 'closed', lookupId });

  expect(await attemptsOf(run, 0)).toMatchObject([
    { pass: 1, lookupId, reused: false },
    { pass: 2, lookupId, reused: true },
  ]);
  expect(await money(run)).toEqual({ reservedMicros: 0, spentMicros: 7000, costMicros: 7000 });
});

test('asks the next provider although the first one answered the same input', async () => {
  const run = await startRunning();
  const request = { inputHash: 'same' };
  const firstId = await run.send(0, request);
  await run.settle(0, firstId, { status: 'not_found', costMicros: 7000 });

  const secondId = await run.send(0, { ...request, position: 2, endpointId: 'other' });

  expect(secondId).not.toBe(firstId);
  expect(await readLookup(secondId)).toMatchObject({ endpointId: 'other', status: 'in_progress' });
});

test('a saved answer needs neither room nor a running run', async () => {
  const run = await startRunning({ spendingLimitMicros: 7000 });
  const request = { inputHash: 'same' };
  const lookupId = await run.send(0, request);
  await run.settle(0, lookupId);

  expect(await run.reserve(1, request)).toEqual({ kind: 'closed', lookupId });
  await run.stop();
  expect(await run.reserve(2, request)).toEqual({ kind: 'closed', lookupId });

  expect(await money(run)).toEqual({ reservedMicros: 0, spentMicros: 7000, costMicros: 7000 });
});

test('a released lookup holds no money', async () => {
  const run = await startRunning({ spendingLimitMicros: 7000 });
  const lookupId = await run.send(0);
  await database
    .update(lookups)
    .set({ sendCount: 2, sentAt: new Date('2026-12-15T12:00:01Z') })
    .where(eq(lookups.id, lookupId));
  const rateLimitedUntil = new Date('2026-12-15T12:05:00Z');

  expect(await run.release(0, lookupId, rateLimitedUntil)).toBe(true);

  expect(await readLookup(lookupId)).toMatchObject({
    status: 'waiting',
    reservedMicros: 0,
    rateLimitedUntil,
    sendCount: 0,
    sentAt: null,
  });
  expect(await money(run)).toEqual({ reservedMicros: 0, spentMicros: 0, costMicros: 0 });
  await run.send(1);
  expect(await run.reserve(0)).toEqual({ kind: 'no_room' });
  await run.stop();
  expect(await run.reserve(0)).toEqual({ kind: 'run_not_running' });
});

test('one row takes over a released lookup', async () => {
  const run = await startRunning();
  const request = { inputHash: 'same' };
  const lookupId = await run.send(0, request);
  await run.release(0, lookupId, new Date('2026-12-15T12:05:00Z'));

  const reservations = await Promise.all(
    [0, 1, 0, 1].map((rowIndex) => run.reserve(rowIndex, request)),
  );

  expect(reservations.filter(({ kind }) => kind === 'send')).toEqual([{ kind: 'send', lookupId }]);
  expect(await money(run)).toMatchObject({ reservedMicros: 7000, spentMicros: 0 });
});

test('a lookup taken over belongs to the row that sends it', async () => {
  const run = await startRunning();
  const request = { inputHash: 'same' };
  const lookupId = await run.send(0, request);
  await run.release(0, lookupId, new Date('2026-12-15T12:05:00Z'));

  expect(await run.reserve(1, { ...request, tokenFingerprint: 'new', priceMicros: 8000 })).toEqual({
    kind: 'send',
    lookupId,
  });

  expect(await readLookup(lookupId)).toMatchObject({
    status: 'in_progress',
    ownerRowId: run.rowIdAt(1),
    tokenFingerprint: 'new',
    reservedMicros: 8000,
    rateLimitedUntil: null,
  });
  expect(await run.reserve(0, request)).toEqual({ kind: 'wait' });
  expect(await run.settle(0, lookupId)).toBe(false);
  expect(await run.settle(1, lookupId)).toBe(true);
  expect(await run.reserve(0, request)).toEqual({ kind: 'closed', lookupId });
  expect(await attemptsOf(run, 0)).toMatchObject([{ lookupId, reused: true }]);
  expect(await attemptsOf(run, 1)).toMatchObject([{ lookupId, reused: false }]);
});

test('a waiting retry is sent even if the first pass was recovered meanwhile', async () => {
  const run = await startRunning();
  const firstId = await run.send(0);
  await run.settle(0, firstId, noAnswer);
  const retryId = await run.send(0, { pass: 2 });
  await run.release(0, retryId);
  expect(await recover(run, firstId)).toBe(true);

  expect(await run.reserve(0, { pass: 2 })).toEqual({ kind: 'send', lookupId: retryId });
});

test('a recovered answer is shared while a later pass is still asking', async () => {
  const run = await startRunning();
  const request = { inputHash: 'same' };
  const firstId = await run.send(0, request);
  await run.settle(0, firstId, noAnswer);
  await run.send(0, { ...request, pass: 2 });
  expect(await run.reserve(1, { ...request, pass: 2 })).toEqual({ kind: 'wait' });
  expect(await recover(run, firstId)).toBe(true);

  expect(await run.reserve(1, { ...request, pass: 2 })).toEqual({
    kind: 'closed',
    lookupId: firstId,
  });
});

test('10 parallel recoveries correct the total once', async () => {
  const run = await startRunning();
  const lookupId = await run.send(0);
  await run.settle(0, lookupId, noAnswer);

  const results = await Promise.all(
    Array.from({ length: 10 }, () => recover(run, lookupId, { ...found, costMicros: 3000 })),
  );

  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await money(run)).toEqual({ reservedMicros: 0, spentMicros: 3000, costMicros: 3000 });
  expect(await usage(run)).toMatchObject({ reservedMicros: 0, spentMicros: 3000 });
  expect(await readLookup(lookupId)).toMatchObject({
    status: 'found',
    value: found.value,
    costSource: 'treg',
    failureReason: null,
    tregCallId: 'call-1',
  });
});

test('records a charge above the reserved price in full', async () => {
  const run = await startRunning({ spendingLimitMicros: 10_000 });
  const lookupId = await run.send(0);

  expect(await run.settle(0, lookupId, { ...found, costMicros: 12_000 })).toBe(true);

  expect(await money(run)).toEqual({ reservedMicros: 0, spentMicros: 12_000, costMicros: 12_000 });
  expect(await run.reserve(1)).toEqual({ kind: 'no_room' });
});

test('refuses a negative cost and changes nothing', async () => {
  const run = await startRunning({ spendingLimitMicros: 14_000 });
  const unknownId = await run.send(0);
  await run.settle(0, unknownId, noAnswer);
  const openId = await run.send(1);
  const before = await money(run);
  const answer = { ...found, costMicros: -7000 };
  const violation = { cause: { code: '23514', constraint: 'lookups_cost' } };

  await expect(run.settle(1, openId, answer)).rejects.toMatchObject(violation);
  await expect(recover(run, unknownId, answer)).rejects.toMatchObject(violation);

  expect(await money(run)).toEqual(before);
  expect(await readLookup(openId)).toMatchObject({ status: 'in_progress', costMicros: null });
  expect(await readLookup(unknownId)).toMatchObject({ status: 'unknown', costMicros: 7000 });
  expect(await run.reserve(2)).toEqual({ kind: 'no_room' });
});

test('a late answer changes nothing', async () => {
  const run = await startRunning();
  const openId = await run.send(0);
  const closedId = await run.send(1);
  const releasedId = await run.send(2);
  await run.settle(1, closedId);
  await run.release(2, releasedId);
  const before = await money(run);

  expect(await recover(run, openId)).toBe(false);
  expect(await run.settle(1, closedId, { ...found, costMicros: 9000 })).toBe(false);
  expect(await run.release(1, closedId)).toBe(false);
  expect(await recover(run, closedId)).toBe(false);
  expect(await run.settle(2, releasedId)).toBe(false);
  expect(await run.release(2, releasedId)).toBe(false);

  expect(await money(run)).toEqual(before);
});

test('reservations in two months share the spending limit', async () => {
  const run = await startRunning({ spendingLimitMicros: 7000 });

  const pending = await database.transaction(async (transaction) => {
    await transaction
      .select({ id: runs.id })
      .from(runs)
      .where(eq(runs.id, run.runId))
      .for('update');
    const result = Promise.all([run.reserve(0), run.reserve(1, { at: january })]);
    await waitForLockWaits(database, 2);
    return { result };
  });

  const kinds = (await pending.result).map(({ kind }) => kind);
  expect(kinds.toSorted()).toEqual(['no_room', 'send']);
  expect(await money(run)).toMatchObject({ reservedMicros: 7000 });
});

test('a reservation that waited for a status change sees the new status', async () => {
  const run = await startRunning();

  const pending = await database.transaction(async (transaction) => {
    await transaction.update(runs).set({ status: 'stopping' }).where(eq(runs.id, run.runId));
    const result = run.reserve(0);
    await waitForLockWaits(database, 1);
    return { result };
  });

  expect(await pending.result).toEqual({ kind: 'run_not_running' });
  expect(await money(run)).toMatchObject({ reservedMicros: 0 });
});

test('ignores another workspace', async () => {
  const run = await startRunning();
  const { workspaceId, rowIds } = await createSheetFixture(database);
  const openId = await run.send(0);
  const unknownId = await run.send(1);
  await run.settle(1, unknownId, noAnswer);
  const before = await money(run);
  const reference = { workspaceId, runId: run.runId, rowId: run.rowIdAt(0), lookupId: openId };

  expect(await run.reserve(2, { workspaceId })).toEqual({ kind: 'not_found' });
  expect(await run.reserve(2, { rowId: rowIds[0] ?? '' })).toEqual({ kind: 'not_found' });
  expect(await settleLookup(database, { ...reference, answer: found })).toBe(false);
  expect(await releaseLookup(database, { ...reference, rateLimitedUntil: null })).toBe(false);
  expect(await recover({ ...run, workspaceId }, unknownId)).toBe(false);

  expect(await money(run)).toEqual(before);
});

test('ignores a lookup of another run', async () => {
  const run = await startRunning();
  const other = await startRunning({ workspaceId: run.workspaceId });
  const { workspaceId, runId } = other;
  const openId = await run.send(0);
  const unknownId = await run.send(1);
  await run.settle(1, unknownId, noAnswer);
  await other.send(0);
  const before = await Promise.all([money(run), money(other)]);
  const reference = { workspaceId, runId, rowId: run.rowIdAt(0), lookupId: openId };

  expect(await settleLookup(database, { ...reference, answer: found })).toBe(false);
  expect(await releaseLookup(database, { ...reference, rateLimitedUntil: null })).toBe(false);
  expect(await recover(other, unknownId)).toBe(false);

  expect(await Promise.all([money(run), money(other)])).toEqual(before);
});
