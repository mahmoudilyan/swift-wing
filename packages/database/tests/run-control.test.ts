import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  beginRun,
  changeRunStatus,
  editCell,
  findRun,
  listRunCells,
  listRunsToSignal,
  raiseRunLimit,
  readRun,
  recordSend,
  resumeRunsWithCredits,
  resumeServicePausedRuns,
  retryFailedCells,
  saveAttemptOutcome,
  saveCellResult,
  settleLookup,
  skipEndpoint,
  sumLookupCosts,
  takeRows,
} from '../src/index.ts';
import type { RunStatusChange } from '../src/index.ts';
import { runs, sheets, workspaces } from '../src/schema/index.ts';
import {
  at,
  createEnrichedList,
  createLeads,
  createWorkspace,
  finishRow,
  firstEndpointId,
  firstPriceMicros,
  openRun,
  reserveFirst,
  rowAt,
} from './enriched-list.ts';
import type { LeadResult } from './enriched-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

type Run = { workspaceId: string; runId: string };

async function pause(
  run: Run,
  pauseReason: Extract<RunStatusChange, { to: 'paused' }>['pauseReason'],
) {
  await changeRunStatus(database, {
    ...run,
    revision: 1,
    from: 'running',
    to: 'paused',
    pauseReason,
  });
}

async function createRunWith(results: readonly LeadResult[], isFinished = true) {
  const list = await createEnrichedList(database, { leads: createLeads(results.length) });
  const run = await list.startRun();
  await openRun(database, run);
  for (const [index, result] of results.entries()) {
    await finishRow(database, { ...run, rowId: rowAt(list, index) }, result);
  }
  if (isFinished) {
    await changeRunStatus(database, { ...run, revision: 1, from: 'running', to: 'finished' });
  }
  return { list, run };
}

test('raises a limit once, above the old one and above what is spent', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun({ limitMicros: 1000 });
  await openRun(database, run);
  const raise = (spendingLimitMicros: number, revision = 2) =>
    raiseRunLimit(database, { ...run, revision, spendingLimitMicros });
  expect(await raise(5000, 1)).toBe('changed');
  await pause(run, 'spending_limit');

  expect(await raise(1000)).toBe('too_low');
  expect(await raise(5000, 1)).toBe('changed');
  expect(
    await raiseRunLimit(database, {
      ...run,
      workspaceId: await createWorkspace(database),
      revision: 2,
      spendingLimitMicros: 5000,
    }),
  ).toBe('changed');
  const results = await Promise.all([raise(5000), raise(6000)]);

  expect(results.sort()).toEqual(['changed', 'raised']);
  expect((await findRun(database, run))?.run).toMatchObject({ status: 'starting', revision: 3 });
});

test('takes the failed cells of a finished run back', async () => {
  const { list, run } = await createRunWith(['found', 'error', 'not_found', 'error']);
  await editCell(database, {
    workspaceId: list.workspaceId,
    rowId: rowAt(list, 1),
    columnId: list.companyColumnId,
    value: 'Renamed',
  });

  expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: false })).toEqual({
    status: 'retrying',
    count: 2,
  });

  expect((await findRun(database, run))?.run).toMatchObject({
    status: 'starting',
    revision: 3,
    finishedAt: null,
    spendingLimitMicros: 1_000_000,
  });
  const cells = await listRunCells(database, run);
  expect(cells.map(({ pass, status }) => [status, pass])).toEqual([
    ['found', 1],
    ['queued', 2],
    ['not_found', 1],
    ['queued', 2],
  ]);
  const taken = await openRun(database, run);
  expect(taken).toMatchObject({ rows: [{ pass: 2 }, { pass: 2 }] });
  const [, reopened] = await listRunCells(database, run);
  expect(reopened?.inputs?.['company']).toBe('Renamed');
});

test('retries one cell in a run that is still going', async () => {
  const { list, run } = await createRunWith(['error', 'error'], false);

  expect(
    await retryFailedCells(database, {
      ...run,
      rowIds: [rowAt(list, 1)],
      acceptRepeatCharge: false,
    }),
  ).toEqual({ status: 'retrying', count: 1 });
  expect(await readRun(database, run)).toMatchObject({ status: 'running', revision: 2 });
  expect(
    await retryFailedCells(database, {
      ...run,
      rowIds: [rowAt(list, 1)],
      acceptRepeatCharge: false,
    }),
  ).toEqual({ status: 'nothing_failed' });
});

test('retries a typed cell without losing the typed value on failure', async () => {
  const { list, run } = await createRunWith(['error']);
  await editCell(database, {
    workspaceId: list.workspaceId,
    rowId: rowAt(list, 0),
    columnId: list.columnId,
    value: 'typed@example.com',
  });
  await retryFailedCells(database, {
    ...run,
    rowIds: [rowAt(list, 0)],
    acceptRepeatCharge: false,
  });
  await openRun(database, run);

  expect(await finishRow(database, { ...run, rowId: rowAt(list, 0), pass: 2 }, 'found')).toBe(
    'saved',
  );
});

test('leaves out what was typed in since when it retries every failed cell', async () => {
  const { list, run } = await createRunWith(['error', 'error', 'error']);
  const edit = (index: number, value: string | null) =>
    editCell(database, {
      workspaceId: list.workspaceId,
      rowId: rowAt(list, index),
      columnId: list.columnId,
      value,
    });
  await edit(0, 'typed@example.com');
  await edit(1, null);

  expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: false })).toEqual({
    status: 'retrying',
    count: 1,
  });
  await openRun(database, run);
  await finishRow(database, { ...run, rowId: rowAt(list, 2), pass: 2 }, 'error');
  await edit(2, 'also-typed@example.com');

  expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: false })).toEqual({
    status: 'nothing_failed',
  });
});

test('asks first when a lookup without an answer may have been charged', async () => {
  const list = await createEnrichedList(database, { leads: createLeads(1) });
  const run = await list.startRun();
  await openRun(database, run);
  const row = { ...run, rowId: rowAt(list, 0) };
  const lookupId = await reserveFirst(database, row);
  await recordSend(database, { ...row, lookupId, at, tokenFingerprint: 'fingerprint' });
  await settleLookup(database, {
    ...row,
    lookupId,
    answer: { status: 'unknown', failureReason: 'timed_out' },
  });
  await saveAttemptOutcome(database, {
    ...row,
    pass: 1,
    position: 1,
    outcome: 'failed',
    reason: 'timed_out',
  });
  await saveCellResult(database, { ...row, result: { status: 'error' } });

  expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: false })).toEqual({
    status: 'may_charge_again',
    count: 1,
  });
  expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: true })).toEqual({
    status: 'retrying',
    count: 1,
  });
});

test.each([
  { to: 'stopping', status: 'run_stopping' },
  { to: 'ending', status: 'run_stopping' },
] as const)('refuses a retry while the run is $to', async ({ status, to }) => {
  const { run } = await createRunWith(['error', 'found'], false);
  await changeRunStatus(database, { ...run, revision: 1, from: 'running', to });

  expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: false })).toEqual({
    status,
  });
});

test('names the leads for a new run when the old one was ended', async () => {
  const { list, run } = await createRunWith(['error', 'found'], false);
  await changeRunStatus(database, { ...run, revision: 1, from: 'running', to: 'ending' });
  await changeRunStatus(database, { ...run, revision: 2, from: 'ending', to: 'ended' });

  expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: false })).toEqual({
    status: 'run_ended',
    sheetId: list.sheetId,
    columnId: list.columnId,
    rowIds: [rowAt(list, 0)],
  });
});

test('refuses a retry of cells that another run holds or that are not yours', async () => {
  const { list, run } = await createRunWith(['error', 'found']);
  const workspaceId = await createWorkspace(database);

  expect(
    await retryFailedCells(database, { ...run, workspaceId, acceptRepeatCharge: false }),
  ).toEqual({ status: 'not_found' });
  await list.startRun({ include: { failed: true } });
  expect(await retryFailedCells(database, { ...run, acceptRepeatCharge: false })).toEqual({
    status: 'cells_in_use',
  });
});

test('never loses a retry at the moment a run finishes', async () => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const { run } = await createRunWith(['error'], false);
    const done = await takeRows(database, { ...run, at, limit: 5, openRowIds: [] });
    if (done.kind !== 'done') {
      throw new Error(`The run is not done: ${done.kind}`);
    }

    const [isFinished, retried] = await Promise.all([
      changeRunStatus(database, {
        ...run,
        revision: done.revision,
        from: 'running',
        to: 'finished',
      }),
      retryFailedCells(database, { ...run, acceptRepeatCharge: false }),
    ]);

    expect(retried).toEqual({ status: 'retrying', count: 1 });
    const state = await readRun(database, run);
    expect(state?.status).toBe(isFinished ? 'starting' : 'running');
    const [cell] = await listRunCells(database, run);
    expect(cell).toMatchObject({ status: 'queued', pass: 2 });
    expect(cell?.heldColumnId).not.toBeNull();
  }
});

test('lists every run with work to do and leaves finished ones alone', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  const { run: finished } = await createRunWith(['found']);

  const listed = await listRunsToSignal(database);

  expect(listed).toContainEqual(run);
  expect(listed).not.toContainEqual(finished);
});

async function createPausedForCredits(monthlyAllowanceMicros: number) {
  const list = await createEnrichedList(database, { monthlyAllowanceMicros });
  const run = await list.startRun();
  await openRun(database, run, { limit: 1 });
  await finishRow(database, { ...run, rowId: rowAt(list, 0) }, 'found');
  await pause(run, 'workspace_allowance');
  return { list, run };
}

test('resumes a run when its next lookup fits the credits again', async () => {
  const { list, run } = await createPausedForCredits(1000);
  const { workspaceId } = list;
  const resume = (when: Date) => resumeRunsWithCredits(database, { at: when, workspaceId });
  expect(await resume(at)).toEqual([]);

  await database
    .update(workspaces)
    .set({ monthlyAllowanceMicros: 900 + firstPriceMicros })
    .where(eq(workspaces.id, workspaceId));
  const resumed = await Promise.all([resume(at), resume(at), resume(at)]);

  expect(resumed.flat()).toEqual([run]);
  expect((await readRun(database, run))?.status).toBe('starting');
});

test('resumes a run in a new month', async () => {
  const { list, run } = await createPausedForCredits(1000);

  expect(
    await resumeRunsWithCredits(database, {
      at: new Date('2027-01-01T00:00:00Z'),
      workspaceId: list.workspaceId,
    }),
  ).toEqual([run]);
});

test('keeps runs of deleted lists and deleted workspaces paused', async () => {
  const first = await createPausedForCredits(1_000_000);
  const second = await createPausedForCredits(1_000_000);
  await database.update(sheets).set({ deletedAt: at }).where(eq(sheets.id, first.list.sheetId));
  await database
    .update(workspaces)
    .set({ deletedAt: at })
    .where(eq(workspaces.id, second.list.workspaceId));

  const resumed = await resumeRunsWithCredits(database, { at });

  expect(resumed).not.toContainEqual(first.run);
  expect(resumed).not.toContainEqual(second.run);
});

test('resumes runs that paused because of us with every provider', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await beginRun(database, run);
  await skipEndpoint(database, { ...run, endpointId: firstEndpointId });
  await pause(run, 'service_unavailable');
  const { run: other } = await createPausedForCredits(1000);

  const resumed = await resumeServicePausedRuns(database);

  expect(resumed).toContainEqual(run);
  expect(resumed).not.toContainEqual(other);
  const [state] = await database.select().from(runs).where(eq(runs.id, run.runId));
  expect(state).toMatchObject({ status: 'starting', skippedEndpointIds: [], pauseReason: null });
});

test('adds up what treg charged per workspace and day', async () => {
  const { list } = await createRunWith(['found', 'found', 'not_found']);
  const from = new Date(Date.now() - 60_000);
  const to = new Date(Date.now() + 60_000);

  expect(await sumLookupCosts(database, { from, to })).toContainEqual({
    workspaceId: list.workspaceId,
    micros: 1800,
  });
  const earlier = await sumLookupCosts(database, { from: at, to: from });
  expect(earlier.map(({ workspaceId }) => workspaceId)).not.toContain(list.workspaceId);
});
