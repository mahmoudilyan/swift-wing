import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  changeRunStatus,
  countRunLeads,
  findListHead,
  findRunSummary,
  listRunBarRuns,
  listRuns,
  saveCellResult,
} from '../src/index.ts';
import { events, notices } from '../src/schema/index.ts';
import {
  createEnrichedList,
  createLeads,
  createWorkspace,
  finishRow,
  openRun,
  rowAt,
} from './enriched-list.ts';
import type { LeadResult } from './enriched-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const results = (found: number, notFound: number, error: number): LeadResult[] => [
  ...Array.from({ length: found }, () => 'found' as const),
  ...Array.from({ length: notFound }, () => 'not_found' as const),
  ...Array.from({ length: error }, () => 'error' as const),
];

async function createTwoRuns() {
  const list = await createEnrichedList(database, { leads: createLeads(30) });
  const jobColumnId = await list.addColumn('job_title');
  const email = await list.startRun();
  const job = await list.startRun({ columnId: jobColumnId });
  await openRun(database, email);
  await openRun(database, job);
  for (const [index, result] of results(12, 1, 2).entries()) {
    await finishRow(database, { ...email, rowId: rowAt(list, index) }, result);
  }
  for (const [index, result] of results(11, 2, 1).entries()) {
    const rowId = rowAt(list, index === 13 ? 20 : index);
    await finishRow(database, { ...job, rowId }, result);
  }
  return { list, email, job };
}

test('counts a lead as done when every run is done with it', async () => {
  const { list, email, job } = await createTwoRuns();

  const shown = await listRunBarRuns(database, list.reference);

  expect(shown.map(({ doneCount, id }) => [id, doneCount])).toEqual([
    [job.runId, 14],
    [email.runId, 15],
  ]);
  const total = (key: 'found' | 'noMatch' | 'failed') =>
    shown.reduce((sum, run) => sum + run[key], 0);
  expect([total('found'), total('noMatch'), total('failed')]).toEqual([23, 3, 3]);
  expect(
    await countRunLeads(
      database,
      shown.map(({ id }) => id),
    ),
  ).toEqual({ leadCount: 30, doneCount: 13 });
});

test('keeps a run in the bar that finished while another goes on, and the last one after that', async () => {
  const { list, email, job } = await createTwoRuns();
  await changeRunStatus(database, { ...email, revision: 1, from: 'running', to: 'ending' });
  await changeRunStatus(database, { ...email, revision: 2, from: 'ending', to: 'ended' });
  const ids = async () =>
    (await listRunBarRuns(database, list.reference)).map(({ id }) => id).sort();

  expect(await ids()).toEqual([email.runId, job.runId].sort());
  await changeRunStatus(database, { ...job, revision: 1, from: 'running', to: 'ending' });
  await changeRunStatus(database, { ...job, revision: 2, from: 'ending', to: 'ended' });
  const third = await list.startRun();
  await openRun(database, third);
  await changeRunStatus(database, { ...third, revision: 1, from: 'running', to: 'ending' });
  await changeRunStatus(database, { ...third, revision: 2, from: 'ending', to: 'ended' });

  expect(await ids()).toEqual([third.runId]);
});

test('describes the list with its columns and the bar', async () => {
  const { list } = await createTwoRuns();

  const head = await findListHead(database, list.reference);

  expect(head).toMatchObject({
    name: 'Clinic owners',
    leadCount: 30,
    isLive: false,
    build: null,
    runBar: { leadCount: 30, doneCount: 13 },
  });
  expect(
    head?.columns.map(({ failedCount, output, progress }) => ({
      failedCount,
      output,
      progress,
    })),
  ).toEqual([
    { failedCount: 0, output: null, progress: null },
    { failedCount: 0, output: null, progress: null },
    {
      failedCount: 2,
      output: 'work_email',
      progress: { state: 'active', done: 15, total: 30, found: 12 },
    },
    {
      failedCount: 1,
      output: 'job_title',
      progress: { state: 'active', done: 14, total: 30, found: 11 },
    },
  ]);
});

test('lists runs newest first, page by page, for their own workspace only', async () => {
  const { email, job, list } = await createTwoRuns();
  const { workspaceId } = list;
  const page = (number: number) => listRuns(database, { workspaceId, page: number, pageSize: 1 });

  expect(await page(1)).toMatchObject({ runCount: 2, runs: [{ id: job.runId }] });
  expect(await page(2)).toMatchObject({ runCount: 2, runs: [{ id: email.runId }] });
  const other = await createWorkspace(database);
  expect(await listRuns(database, { workspaceId: other, page: 1, pageSize: 10 })).toEqual({
    runs: [],
    runCount: 0,
  });
  expect(await findRunSummary(database, { ...email, workspaceId: other })).toBeUndefined();
  expect(await findListHead(database, { ...list.reference, workspaceId: other })).toBeUndefined();
  expect(await listRunBarRuns(database, { ...list.reference, workspaceId: other })).toEqual([]);
});

test('records one event per answer, also when it is saved twice', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await openRun(database, run);
  const found = { ...run, rowId: rowAt(list, 0) };
  await finishRow(database, found, 'found');
  await saveCellResult(database, {
    ...found,
    result: { status: 'found', value: 'ada@example.com', endpointId: 'crawl4ai.people.email.find' },
  });
  await finishRow(database, { ...run, rowId: rowAt(list, 1) }, 'not_found');
  await finishRow(database, { ...run, rowId: rowAt(list, 2) }, 'error');

  const recorded = await database
    .select({
      kind: events.kind,
      rowIds: events.rowIds,
      output: events.output,
      verification: events.verification,
    })
    .from(events)
    .where(eq(events.sheetId, list.sheetId))
    .orderBy(events.id);

  expect(recorded).toEqual([
    {
      kind: 'value_found',
      rowIds: [found.rowId],
      output: 'work_email',
      verification: 'verified',
    },
    {
      kind: 'lookup_found_nothing',
      rowIds: [rowAt(list, 1)],
      output: 'work_email',
      verification: null,
    },
  ]);
});

test('tells people once that a run finished or paused', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun({ limitMicros: 200_000 });
  await openRun(database, run);
  await finishRow(database, { ...run, rowId: rowAt(list, 0) }, 'found');
  const change = { ...run, revision: 1, from: 'running' } as const;

  await Promise.all(
    Array.from({ length: 3 }, () =>
      changeRunStatus(database, { ...change, to: 'paused', pauseReason: 'spending_limit' }),
    ),
  );
  await changeRunStatus(database, { ...run, revision: 2, from: 'paused', to: 'starting' });
  await changeRunStatus(database, { ...run, revision: 3, from: 'starting', to: 'running' });
  await changeRunStatus(database, { ...change, revision: 4, to: 'finished' });

  const recorded = await database
    .select()
    .from(notices)
    .where(eq(notices.workspaceId, list.workspaceId))
    .orderBy(notices.createdAt);
  expect(recorded.map(({ kind, path, subject, text }) => ({ kind, path, subject, text }))).toEqual([
    {
      kind: 'run_paused',
      path: `/runs/${run.runId}`,
      subject: 'Work email paused at your 200 credit limit',
      text: '1 of 5 leads are done. Raise the limit to carry on.',
    },
    {
      kind: 'run_finished',
      path: `/runs/${run.runId}`,
      subject: 'Work email finished for Clinic owners',
      text: '1 found, 0 no match, 0 failed. 1 credit used.',
    },
  ]);
});
