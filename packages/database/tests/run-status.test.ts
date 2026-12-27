import { eq } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { changeRunStatus, findRun, listRunCells, startRun } from '../src/index.ts';
import type { RunStatus, RunStatusChange } from '../src/index.ts';
import { lookups, runCells, runs, runStatus } from '../src/schema/index.ts';
import { countLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';

const database = await openTestDatabase();

type Fixture = Awaited<ReturnType<typeof createSheetFixture>>;

const allowedChanges = new Set([
  'starting running',
  'starting ending',
  'running paused',
  'running stopping',
  'running finished',
  'running ending',
  'stopping stopped',
  'stopping ending',
  'paused starting',
  'paused ending',
  'stopped starting',
  'stopped ending',
  'ending ended',
]);

const everyPair = runStatus.enumValues.flatMap((from) =>
  runStatus.enumValues.map((to) => ({ from, to })),
);

function startFullRun(fixture: Fixture) {
  return startRun(database, {
    workspaceId: fixture.workspaceId,
    versionId: fixture.versionId,
    columnName: 'Work email',
    kind: 'full',
    rowIds: fixture.rowIds,
    spendingLimitMicros: null,
  });
}

async function createRunIn(status: RunStatus) {
  const fixture = await createSheetFixture(database);
  const result = await startFullRun(fixture);
  if (result.status !== 'started') {
    throw new Error(`The run did not start: ${result.status}`);
  }
  await database
    .update(runs)
    .set({ status, pauseReason: status === 'paused' ? 'spending_limit' : null })
    .where(eq(runs.id, result.runId));
  return { fixture, workspaceId: fixture.workspaceId, runId: result.runId };
}

type CreatedRun = Awaited<ReturnType<typeof createRunIn>>;

function change({ workspaceId, runId }: CreatedRun, from: RunStatus, to: RunStatus, revision = 0) {
  const request = { workspaceId, runId, revision, from };
  const statusChange: RunStatusChange =
    to === 'paused' ? { ...request, to, pauseReason: 'spending_limit' } : { ...request, to };
  return changeRunStatus(database, statusChange);
}

async function readRun({ workspaceId, runId }: CreatedRun) {
  const found = await findRun(database, { workspaceId, runId });
  return found?.run;
}

function insertLookup(
  target: Pick<typeof database, 'insert'>,
  { fixture, runId }: CreatedRun,
  status: 'in_progress' | 'waiting' = 'in_progress',
) {
  return target.insert(lookups).values({
    runId,
    endpointId: 'finder',
    inputHash: 'hash',
    pass: 1,
    status,
    ownerRowId: fixture.rowIds[0] ?? '',
    usageMonth: '2026-12-01',
    tokenFingerprint: 'fingerprint',
    reservedMicros: status === 'in_progress' ? 7000 : 0,
  });
}

function closeLookups({ runId }: CreatedRun) {
  return database
    .update(lookups)
    .set({ status: 'not_found', reservedMicros: 0, costMicros: 0, costSource: 'treg' })
    .where(eq(lookups.runId, runId));
}

test('applies one of 10 parallel changes', async () => {
  const run = await createRunIn('running');

  const results = await Promise.all(
    Array.from({ length: 10 }, () => change(run, 'running', 'stopping')),
  );

  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await readRun(run)).toMatchObject({ status: 'stopping', revision: 1 });
});

test.each(everyPair)('allows only these changes: $from to $to', async ({ from, to }) => {
  const run = await createRunIn(from);
  const allowed = allowedChanges.has(`${from} ${to}`);

  expect(await change(run, from, to)).toBe(allowed);
  expect(await readRun(run)).toMatchObject({
    status: allowed ? to : from,
    revision: allowed ? 1 : 0,
  });
});

test('ignores a change based on an old status or revision', async () => {
  const run = await createRunIn('running');

  expect(await change(run, 'running', 'stopping', 1)).toBe(false);
  expect(await change(run, 'starting', 'running')).toBe(false);
  expect(await readRun(run)).toMatchObject({ status: 'running', revision: 0 });
});

test.each([
  ['running', 'finished'],
  ['stopping', 'stopped'],
  ['ending', 'ended'],
] as const)(
  'does not finish, stop or end while a lookup is in progress: %s to %s',
  async (from, to) => {
    const run = await createRunIn(from);
    await insertLookup(database, run);

    expect(await change(run, from, to)).toBe(false);
    await closeLookups(run);
    expect(await change(run, from, to)).toBe(true);
  },
);

test('finishes while a lookup is only waiting', async () => {
  const run = await createRunIn('running');
  await insertLookup(database, run, 'waiting');

  expect(await change(run, 'running', 'finished')).toBe(true);
});

test.each(['update', 'key share'] as const)(
  'sees a lookup saved while it waited for a lock held for %s',
  async (strength) => {
    const run = await createRunIn('running');
    let settled = false;

    const pending = await database.transaction(async (transaction) => {
      await transaction
        .select({ id: runs.id })
        .from(runs)
        .where(eq(runs.id, run.runId))
        .for(strength);
      await insertLookup(transaction, run);
      const result = change(run, 'running', 'finished').finally(() => {
        settled = true;
      });
      await vi.waitFor(
        async () => {
          expect(settled || (await countLockWaits(database)) > 0).toBe(true);
        },
        { timeout: 10_000 },
      );
      return { result };
    });

    expect(await pending.result).toBe(false);
    expect(await readRun(run)).toMatchObject({ status: 'running', revision: 0 });
  },
);

test.each([
  ['running', 'finished'],
  ['ending', 'ended'],
] as const)('frees the cells when a run finishes or ends: %s to %s', async (from, to) => {
  const run = await createRunIn(from);
  expect(await startFullRun(run.fixture)).toEqual({ status: 'cells_in_use' });

  expect(await change(run, from, to)).toBe(true);

  const cells = await listRunCells(database, run);
  expect(cells.map((cell) => cell.heldColumnId)).toEqual(run.fixture.rowIds.map(() => null));
  expect((await readRun(run))?.finishedAt).toBeInstanceOf(Date);
  expect(await startFullRun(run.fixture)).toMatchObject({ status: 'started' });
});

test.each([
  ['running', 'paused'],
  ['stopping', 'stopped'],
] as const)(
  'puts running cells back in the queue when a run pauses or stops: %s to %s',
  async (from, to) => {
    const run = await createRunIn(from);
    await database
      .update(runCells)
      .set({ status: 'running', inputs: { domain: 'example.com' } })
      .where(eq(runCells.runId, run.runId));
    await database
      .update(runCells)
      .set({ status: 'found' })
      .where(eq(runCells.rowId, run.fixture.rowIds[0] ?? ''));
    const before = await listRunCells(database, run);

    expect(await change(run, from, to)).toBe(true);

    const after = await listRunCells(database, run);
    expect(after.map(({ status, inputs, heldColumnId }) => [status, inputs, heldColumnId])).toEqual(
      before.map(({ status, inputs, heldColumnId }) => [
        status === 'found' ? 'found' : 'queued',
        inputs,
        heldColumnId,
      ]),
    );
    const moved = after.filter((cell, index) => cell.changedAt > (before[index]?.changedAt ?? 0));
    expect(moved.map((cell) => cell.ordinal)).toEqual([2, 3, 4, 5]);
    expect((await readRun(run))?.finishedAt).toBeNull();
  },
);

test('puts running cells back in the queue when an ending run ends', async () => {
  const run = await createRunIn('running');
  await database
    .update(runCells)
    .set({ status: 'running', inputs: { domain: 'example.com' } })
    .where(eq(runCells.runId, run.runId));

  expect(await change(run, 'running', 'ending')).toBe(true);
  expect(await change(run, 'ending', 'ended', 1)).toBe(true);

  const cells = await listRunCells(database, run);
  expect(cells.map(({ status, inputs, heldColumnId }) => [status, inputs, heldColumnId])).toEqual(
    run.fixture.rowIds.map(() => ['queued', { domain: 'example.com' }, null]),
  );
});

test.each(['finished', 'paused'] as const)(
  'leaves the cells of every other run alone when a run is %s',
  async (to) => {
    const run = await createRunIn('running');
    const other = await createRunIn('running');
    await database
      .update(runCells)
      .set({ status: 'running' })
      .where(eq(runCells.runId, other.runId));
    const before = await listRunCells(database, other);

    expect(await change(run, 'running', to)).toBe(true);

    expect(before).toHaveLength(5);
    expect(await listRunCells(database, other)).toEqual(before);
  },
);

test('a start that races a finishing run starts or finds the cells in use', async () => {
  for (let repeat = 0; repeat < 10; repeat += 1) {
    const run = await createRunIn('running');

    const [started, finished] = await Promise.all([
      startFullRun(run.fixture),
      change(run, 'running', 'finished'),
    ]);

    expect(['started', 'cells_in_use']).toContain(started.status);
    expect(finished).toBe(true);
  }
});

test.each(['starting', 'ending'] as const)(
  'keeps the pause reason until the run moves to %s',
  async (to) => {
    const run = await createRunIn('running');
    const paused = {
      pauseReason: 'provider_price',
      blockedEndpointId: 'finder',
      blockedPriceMicros: 9000,
    } as const;

    expect(
      await changeRunStatus(database, {
        workspaceId: run.workspaceId,
        runId: run.runId,
        revision: 0,
        from: 'running',
        to: 'paused',
        ...paused,
      }),
    ).toBe(true);
    expect(await readRun(run)).toMatchObject({ status: 'paused', ...paused });

    expect(await change(run, 'paused', to, 1)).toBe(true);
    expect(await readRun(run)).toMatchObject({
      status: to,
      revision: 2,
      pauseReason: null,
      blockedEndpointId: null,
      blockedPriceMicros: null,
    });
  },
);

test('ignores another workspace', async () => {
  const run = await createRunIn('running');
  const other = await createSheetFixture(database);

  expect(await change({ ...run, workspaceId: other.workspaceId }, 'running', 'stopping')).toBe(
    false,
  );
  expect(await readRun(run)).toMatchObject({ status: 'running', revision: 0 });
});
