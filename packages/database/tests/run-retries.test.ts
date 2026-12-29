import { eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import {
  beginRun,
  changeRunStatus,
  claimDataSource,
  readRun,
  resumeServicePausedRuns,
  retryServicePausedRuns,
  skipEndpoint,
  takeRows,
} from '../src/index.ts';
import type { PauseReason } from '../src/index.ts';
import { dataSource, notices, runs, sheets, workspaces } from '../src/schema/index.ts';
import {
  createEnrichedList,
  finishRow,
  firstEndpointId,
  openRun,
  reserveFirst,
  rowAt,
} from './enriched-list.ts';
import type { EnrichedList } from './enriched-list.ts';
import { openTestDatabase } from './open-test-database.ts';

type Run = { workspaceId: string; runId: string };

const database = await openTestDatabase();
const start = new Date('2026-12-15T12:00:00Z');
const minutes = (count: number) => new Date(start.getTime() + count * 60_000);
const ids = (found: readonly Run[]) => found.map(({ runId }) => runId).toSorted();

beforeEach(async () => {
  await claimDataSource(database, { mode: 'live', at: start });
  await database.update(dataSource).set({ retryAt: null, retryCount: 0 });
  await database
    .update(runs)
    .set({ status: 'ended', pauseReason: null, finishedAt: start, retriedAt: null });
});

async function pause(run: Run, pauseReason: PauseReason = 'service_unavailable') {
  const state = await readRun(database, run);
  const change = { ...run, revision: state?.revision ?? 0, pauseReason } as const;
  expect(await changeRunStatus(database, { ...change, from: 'running', to: 'paused' })).toBe(true);
}

async function createPaused(reason?: PauseReason) {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await beginRun(database, run);
  await pause(run, reason);
  return { list, run };
}

async function failAgain(run: Run) {
  await beginRun(database, run);
  await pause(run);
}

const take = (run: Run, openRowIds: readonly string[] = []) =>
  takeRows(database, { ...run, openRowIds, limit: 25, at: start });

async function answerOne({ list, run }: { list: EnrichedList; run: Run }) {
  await openRun(database, run);
  await finishRow(database, { ...run, rowId: rowAt(list, 0) }, 'not_found');
  return take(run);
}

test('tries one run after another, with pauses that grow up to half an hour', async () => {
  const { run } = await createPaused();
  const triedAt: number[] = [];

  for (let minute = 0; minute <= 125; minute += 1) {
    const [retried] = await retryServicePausedRuns(database, { at: minutes(minute) });
    if (retried !== undefined) {
      expect(retried).toEqual(run);
      triedAt.push(minute);
      await failAgain(run);
    }
  }

  expect(triedAt).toEqual([0, 2, 6, 14, 30, 60, 90, 120]);
});

test('lets one run ask for all of them while the problem lasts, each in its turn', async () => {
  const first = await createPaused();
  const second = await createPaused();
  const third = await createPaused();
  const all = [first.run, second.run, third.run];

  expect(ids(await retryServicePausedRuns(database, { at: start }))).toEqual(ids(all));
  for (const run of all) {
    await failAgain(run);
  }
  const turns = [];
  for (const minute of [2, 6, 14]) {
    const retried = await retryServicePausedRuns(database, { at: minutes(minute) });
    expect(retried).toHaveLength(1);
    for (const run of retried) {
      await failAgain(run);
    }
    turns.push(...retried);
  }

  expect(ids(turns)).toEqual(ids(all));
});

test('lets a run that waits for the first time go before those that were tried', async () => {
  const early = await createPaused();
  await retryServicePausedRuns(database, { at: start });
  await failAgain(early.run);
  const late = await createPaused();

  expect(await retryServicePausedRuns(database, { at: minutes(2) })).toEqual([late.run]);
});

test('asks for one lead at a time until a provider answers, then all runs go on', async () => {
  const first = await createPaused();
  const second = await createPaused();
  await retryServicePausedRuns(database, { at: start });
  await failAgain(first.run);
  await failAgain(second.run);
  const [retried] = await retryServicePausedRuns(database, { at: minutes(2) });
  const { going, waiting } =
    retried?.runId === first.run.runId
      ? { going: first, waiting: second }
      : { going: second, waiting: first };

  const { list, run } = going;
  const rowId = rowAt(list, 0);
  await beginRun(database, run);
  expect(await take(run)).toMatchObject({ kind: 'rows', rows: [{ rowId }] });
  expect(await take(run, [rowId])).toEqual({ kind: 'wait' });
  expect(await retryServicePausedRuns(database, { at: minutes(3) })).toEqual([]);

  await finishRow(database, { ...run, rowId }, 'found');
  expect(await take(run)).toMatchObject({ kind: 'rows', rows: { length: 4 } });
  expect(await retryServicePausedRuns(database, { at: minutes(4) })).toEqual([waiting.run]);
});

test('does not take a refusal, or a lead without a lookup, for an answer', async () => {
  const { list, run } = await createPaused();
  await retryServicePausedRuns(database, { at: start });
  await beginRun(database, run);

  await take(run);
  await finishRow(database, { ...run, rowId: rowAt(list, 0) }, 'error');

  expect(await take(run)).toMatchObject({ kind: 'rows', rows: { length: 1 } });
});

test('does not take an answer from before the problem for a new one', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await answerOne({ list, run });
  await pause(run);
  await retryServicePausedRuns(database, { at: start });
  await beginRun(database, run);

  expect(await take(run)).toMatchObject({ kind: 'rows', rows: { length: 1 } });
});

test('starts with short pauses again after a problem that is over', async () => {
  const early = await createPaused();
  for (const minute of [0, 2, 6]) {
    await retryServicePausedRuns(database, { at: minutes(minute) });
    await failAgain(early.run);
  }
  await changeRunStatus(database, {
    ...early.run,
    revision: (await readRun(database, early.run))?.revision ?? 0,
    from: 'paused',
    to: 'ending',
  });
  expect(await retryServicePausedRuns(database, { at: minutes(7) })).toEqual([]);

  const { run } = await createPaused();

  expect(await retryServicePausedRuns(database, { at: minutes(8) })).toEqual([run]);
});

test('keeps the long pauses while the run that asks still waits for its answer', async () => {
  const { run } = await createPaused();
  for (const minute of [0, 2]) {
    await retryServicePausedRuns(database, { at: minutes(minute) });
    await failAgain(run);
  }
  await retryServicePausedRuns(database, { at: minutes(6) });
  expect(await retryServicePausedRuns(database, { at: minutes(7) })).toEqual([]);
  await failAgain(run);

  expect(await retryServicePausedRuns(database, { at: minutes(8) })).toEqual([]);
  expect(await retryServicePausedRuns(database, { at: minutes(14) })).toEqual([run]);
});

test('ten workers at once try a run once', async () => {
  const first = await createPaused();
  await retryServicePausedRuns(database, { at: start });
  await failAgain(first.run);
  await createPaused();

  const retried = await Promise.all(
    Array.from({ length: 10 }, () => retryServicePausedRuns(database, { at: minutes(2) })),
  );

  expect(retried.flat()).toHaveLength(1);
});

test('leaves alone what a person, a limit or missing credits paused', async () => {
  await createPaused('spending_limit');
  await createPaused('workspace_allowance');
  const { run } = await createPaused();
  await retryServicePausedRuns(database, { at: start });
  await beginRun(database, run);
  const byPerson = { ...run, revision: 4, from: 'running', to: 'stopping' } as const;
  expect(await changeRunStatus(database, byPerson)).toBe(true);
  const stopped = { ...run, revision: 5, from: 'stopping', to: 'stopped' } as const;
  expect(await changeRunStatus(database, stopped)).toBe(true);

  expect(await retryServicePausedRuns(database, { at: minutes(60) })).toEqual([]);
});

test('leaves alone the runs of deleted lists and workspaces', async () => {
  const first = await createPaused();
  const second = await createPaused();
  await database.update(sheets).set({ deletedAt: start }).where(eq(sheets.id, first.list.sheetId));
  await database
    .update(workspaces)
    .set({ deletedAt: start })
    .where(eq(workspaces.id, second.list.workspaceId));

  expect(await retryServicePausedRuns(database, { at: start })).toEqual([]);
});

test('tries every provider again, also those that were left out', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await beginRun(database, run);
  await skipEndpoint(database, { ...run, endpointId: firstEndpointId });
  await pause(run, 'provider_unavailable');

  await retryServicePausedRuns(database, { at: start });

  const [state] = await database.select().from(runs).where(eq(runs.id, run.runId));
  expect(state).toMatchObject({ status: 'starting', skippedEndpointIds: [], pauseReason: null });
});

test('tells people once about a problem on our side, however often it is tried', async () => {
  const { list, run } = await createPaused();
  for (const minute of [0, 2, 6]) {
    await retryServicePausedRuns(database, { at: minutes(minute) });
    await failAgain(run);
  }

  const saved = await database
    .select({ subject: notices.subject, text: notices.text })
    .from(notices)
    .where(eq(notices.workspaceId, list.workspaceId));
  expect(saved).toEqual([
    {
      subject: 'Work email paused because of a problem on our side',
      text: 'Nothing more is being spent. It resumes by itself.',
    },
  ]);
});

test('the command resumes every run at full speed and forgets the pauses', async () => {
  const { list, run } = await createPaused();
  await retryServicePausedRuns(database, { at: start });
  await failAgain(run);

  expect(await resumeServicePausedRuns(database)).toEqual([run]);

  expect(await openRun(database, run)).toMatchObject({ kind: 'rows', rows: { length: 5 } });
  await reserveFirst(database, { ...run, rowId: rowAt(list, 0) });
  await pause(run);
  expect(await retryServicePausedRuns(database, { at: minutes(1) })).toEqual([run]);
});
