import { randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import {
  beginRun,
  changeRunStatus,
  claimDataSource,
  findLookup,
  readRun,
  resumeServicePausedRuns,
  retryServicePausedRuns,
  saveAttemptOutcome,
  saveCellResult,
  settleLookup,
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

beforeEach(async () => {
  await claimDataSource(database, { mode: 'live', at: start });
  await database.update(dataSource).set({ answeredAt: null });
  await database.update(runs).set({ status: 'ended', pauseReason: null, finishedAt: start });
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

async function failUntil(run: Run, end: number) {
  for (const minute of [0, 2, 6, 14, 30].filter((turn) => turn <= end)) {
    expect(await retryServicePausedRuns(database, { at: minutes(minute) })).toEqual([run]);
    await failAgain(run);
  }
}

test('tries a run again with pauses that grow up to half an hour', async () => {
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

test('runs that always fail hold back no run whose problem is over', async () => {
  for (let index = 0; index < 5; index += 1) {
    await createPaused();
  }
  const healthy = await createPaused();
  const fixedAt = 125;
  const answeredAt: number[] = [];

  for (let minute = 0; minute <= 200; minute += 1) {
    for (const run of await retryServicePausedRuns(database, { at: minutes(minute) })) {
      if (run.runId === healthy.run.runId && minute >= fixedAt) {
        await answerOne(healthy);
        answeredAt.push(minute);
      } else {
        await failAgain(run);
      }
    }
  }

  expect(answeredAt).toEqual([150]);
});

test('tries at most 50 runs a minute, and the others in the next one', async () => {
  const { list, run } = await createPaused();
  const [sample] = await database.select().from(runs).where(eq(runs.id, run.runId));
  if (sample === undefined) {
    throw new Error('The run does not exist');
  }
  const copies = Array.from({ length: 51 }, () => ({ ...sample, id: randomUUID() }));
  await database.insert(runs).values(copies);

  expect(await retryServicePausedRuns(database, { at: start })).toHaveLength(50);
  expect(await retryServicePausedRuns(database, { at: minutes(1) })).toHaveLength(2);
  await database.delete(runs).where(and(eq(runs.sheetId, list.sheetId), ne(runs.id, run.runId)));
});

test('tries a run that pauses later without waiting for the others', async () => {
  const early = await createPaused();
  await failUntil(early.run, 6);
  const late = await createPaused();

  expect(await retryServicePausedRuns(database, { at: minutes(7) })).toEqual([late.run]);
});

test('asks for one lead at a time until a provider answers, then all runs go on', async () => {
  const waiting = await createPaused();
  await failUntil(waiting.run, 14);
  const { list, run } = await createPaused();
  expect(await retryServicePausedRuns(database, { at: minutes(15) })).toEqual([run]);

  const rowId = rowAt(list, 0);
  await beginRun(database, run);
  expect(await take(run)).toMatchObject({ kind: 'rows', rows: [{ rowId }] });
  expect(await take(run, [rowId])).toEqual({ kind: 'wait' });
  expect(await retryServicePausedRuns(database, { at: minutes(16) })).toEqual([]);

  await finishRow(database, { ...run, rowId }, 'found');
  expect(await take(run)).toMatchObject({ kind: 'rows', rows: { length: 4 } });
  expect(await retryServicePausedRuns(database, { at: minutes(17) })).toEqual([waiting.run]);
  await failAgain(waiting.run);
  expect(await retryServicePausedRuns(database, { at: minutes(18) })).toEqual([]);
  expect(await retryServicePausedRuns(database, { at: minutes(19) })).toEqual([waiting.run]);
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
  await failUntil(early.run, 14);
  expect(await retryServicePausedRuns(database, { at: minutes(30) })).toEqual([early.run]);
  await answerOne(early);
  await pause(early.run);

  const triedAt: number[] = [];
  for (let minute = 40; minute <= 50; minute += 1) {
    if ((await retryServicePausedRuns(database, { at: minutes(minute) })).length > 0) {
      triedAt.push(minute);
      await failAgain(early.run);
    }
  }
  expect(triedAt).toEqual([40, 42, 46]);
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
  const { run } = await createPaused();
  await failUntil(run, 0);

  const retried = await Promise.all(
    Array.from({ length: 10 }, () => retryServicePausedRuns(database, { at: minutes(2) })),
  );

  expect(retried.flat()).toEqual([run]);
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

test('the command resumes every run and forgets the pauses', async () => {
  const { list, run } = await createPaused();
  await failUntil(run, 14);

  expect(await resumeServicePausedRuns(database)).toEqual([run]);

  expect(await answerOne({ list, run })).toMatchObject({ kind: 'rows', rows: { length: 4 } });
  await pause(run);
  expect(await retryServicePausedRuns(database, { at: minutes(1) })).toEqual([run]);
});

test('asks again for free refusals of unfinished leads, and only for those', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await openRun(database, run);
  const refuse = async (index: number, costMicros: number) => {
    const row = { ...run, rowId: rowAt(list, index) };
    const lookupId = await reserveFirst(database, row);
    await settleLookup(database, {
      ...row,
      lookupId,
      answer: { status: 'failed', costMicros, failureReason: 'source_unavailable' },
    });
    const outcome = { outcome: 'failed', reason: 'source_unavailable' } as const;
    await saveAttemptOutcome(database, { ...row, pass: 1, position: 1, ...outcome });
    return { lookupId, row };
  };
  const free = await refuse(0, 0);
  const paid = await refuse(1, 900);
  const finished = await refuse(2, 0);
  await saveCellResult(database, { ...finished.row, result: { status: 'error' } });
  await pause(run);

  await retryServicePausedRuns(database, { at: start });

  const read = ({ lookupId }: { lookupId: string }) => findLookup(database, { ...run, lookupId });
  expect(await read(free)).toMatchObject({
    status: 'waiting',
    costMicros: null,
    failureReason: null,
    sendCount: 0,
  });
  expect(await read(paid)).toMatchObject({ status: 'failed', costMicros: 900 });
  expect(await read(finished)).toMatchObject({ status: 'failed', costMicros: 0 });
});
