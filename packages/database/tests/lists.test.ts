import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  changeRunStatus,
  createEmptyList,
  createLeadList as createListOfLeads,
  deleteList,
  endSheetRuns,
  findBuilderFacts,
  findList,
  findListBuild,
  findListProgress,
  findRun,
  listLists,
  renameList,
  startRun,
  stopListBuild,
} from '../src/index.ts';
import type { RunStatus } from '../src/index.ts';
import { indexWorkspaceChanges } from '../src/queries/index-changes.ts';
import { listColumns } from '../src/queries/list-columns.ts';
import { runCells, runs, sheets } from '../src/schema/index.ts';
import { importTestFile } from './import-file.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { describePeople, peopleRules, savePage, startTestBuild } from './people-build.ts';
import { startRunningRun } from './running-run.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

async function readList(workspaceId: string, sheetId: string) {
  const lists = await listLists(database, workspaceId);
  return takeFirst(lists.filter(({ id }) => id === sheetId));
}

test('describes a CSV, search, copied and live list from the database', async () => {
  const workspaceId = await createWorkspace(database);
  const csv = await importTestFile(database, { workspaceId, name: 'Partners' });
  const search = await startTestBuild(database, { workspaceId, peopleCount: 3 });
  await savePage(database, search.buildId, describePeople(1, 3));
  const leads = { workspaceId, rules: peopleRules };
  const live = { ...leads, requestId: randomUUID(), name: 'Live', isLive: true };
  const copied = { ...leads, requestId: randomUUID(), name: 'Copied', isLive: false };
  await createListOfLeads(database, live);
  await createListOfLeads(database, copied);

  expect(await readList(workspaceId, csv.listId)).toMatchObject({
    name: 'Partners',
    source: 'csv',
    isLive: false,
    leadCount: 2,
    emailCount: null,
    state: 'not_run',
    spentMicros: 0,
  });
  expect(await readList(workspaceId, search.listId)).toMatchObject({
    source: 'people_search',
    leadCount: 3,
    spentMicros: 3000,
  });
  expect(await readList(workspaceId, live.requestId)).toMatchObject({
    source: 'leads',
    isLive: true,
    leadCount: 3,
    emailCount: 0,
    state: 'none',
  });
  expect(await readList(workspaceId, copied.requestId)).toMatchObject({
    source: 'leads',
    isLive: false,
    state: 'not_run',
  });
  expect(await listLists(database, await createWorkspace(database))).toEqual([]);
});

test('shows a build while it runs, and where it stopped', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startTestBuild(database, { workspaceId, peopleCount: 500 });
  await savePage(database, buildId, describePeople(1, 15));
  const buildProgress = { done: 15, total: 500 };

  expect(await readList(workspaceId, listId)).toMatchObject({ state: 'adding', buildProgress });
  await stopListBuild(database, buildId);
  expect(await readList(workspaceId, listId)).toMatchObject({ state: 'stopped', buildProgress });
});

test.each<[string, RunStatus]>([
  ['running', 'starting'],
  ['running', 'running'],
  ['paused', 'paused'],
  ['paused', 'stopping'],
  ['paused', 'stopped'],
  ['ended', 'ending'],
  ['ended', 'ended'],
  ['finished', 'finished'],
])('shows %s for a run that is %s', async (state, status) => {
  const { workspaceId, sheetId, runId } = await startRunningRun(database);
  const pauseReason = status === 'paused' ? 'spending_limit' : null;
  await database.update(runs).set({ status, pauseReason }).where(eq(runs.id, runId));

  expect(await readList(workspaceId, sheetId)).toMatchObject({ state });

  await database.update(runs).set({ kind: 'test' }).where(eq(runs.id, runId));
  expect(await readList(workspaceId, sheetId)).toMatchObject({ state: 'not_run' });
});

test('counts leads that are done in every shown run of a list', async () => {
  const { workspaceId, sheetId, runId, versionId, rowIds } = await startRunningRun(database);
  await database
    .update(runCells)
    .set({
      status: sql`(array['found', 'not_found', 'error', 'queued', 'queued'])[ordinal]::cell_status`,
    })
    .where(eq(runCells.runId, runId));
  expect((await findListProgress(database, [sheetId])).get(sheetId)).toEqual({ done: 3, total: 5 });

  const [second] = await database
    .insert(runs)
    .values({ sheetId, versionId, columnName: 'Phone', kind: 'full' })
    .returning({ id: runs.id });
  await database.insert(runCells).values(
    rowIds.map((rowId, index) => ({
      sheetId,
      runId: second?.id ?? '',
      rowId,
      ordinal: index + 1,
      status: index === 0 ? ('skipped' as const) : ('running' as const),
    })),
  );

  expect((await findListProgress(database, [sheetId])).get(sheetId)).toEqual({ done: 1, total: 5 });
  await database
    .update(runs)
    .set({ status: 'finished', finishedAt: new Date('2020-01-01T00:00:00Z') })
    .where(eq(runs.id, second?.id ?? ''));
  expect((await findListProgress(database, [sheetId])).get(sheetId)).toEqual({ done: 3, total: 5 });
  expect(await readList(workspaceId, sheetId)).toMatchObject({ state: 'running' });
});

test('creates one empty list with three columns for a repeated request', async () => {
  const workspaceId = await createWorkspace(database);
  const request = { workspaceId, requestId: randomUUID(), name: 'Prospects' };

  const results = await Promise.all([1, 2, 3].map(() => createEmptyList(database, request)));

  expect(results).toEqual([1, 2, 3].map(() => ({ status: 'created', listId: request.requestId })));
  expect((await listColumns(database, request.requestId)).map(({ name }) => name)).toEqual([
    'Name',
    'Company',
    'Job title',
  ]);
  expect(await listLists(database, workspaceId)).toHaveLength(1);
  const stranger = await createWorkspace(database);
  expect(await createEmptyList(database, { ...request, workspaceId: stranger })).toEqual({
    status: 'other_workspace',
  });
});

test('renames a list only for its workspace, and not after it is deleted', async () => {
  const { workspaceId, sheetId } = await createSheetFixture(database);
  const request = { workspaceId, sheetId, name: 'Renamed' };
  const strange = { ...request, workspaceId: await createWorkspace(database) };

  expect(await renameList(database, strange)).toBe(false);
  expect(await renameList(database, request)).toBe(true);
  expect(await findList(database, request)).toEqual({
    id: sheetId,
    name: 'Renamed',
    isLive: false,
  });
  expect(await deleteList(database, strange)).toBeUndefined();
  expect(await deleteList(database, request)).toEqual({ endedRunIds: [] });
  expect(await renameList(database, request)).toBe(false);
  expect(await findList(database, request)).toBeUndefined();
  expect(await deleteList(database, request)).toBeUndefined();
});

test('ends every unfinished run of a deleted list, and starts no run after it', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, sheetId, versionId, runId, rowIds } = run;
  const test = await startRun(database, {
    workspaceId,
    versionId,
    columnName: 'Work email',
    kind: 'test',
    rowIds,
    spendingLimitMicros: null,
  });
  const testRunId = test.status === 'started' ? test.runId : '';

  expect(await deleteList(database, { workspaceId, sheetId })).toEqual({
    endedRunIds: [runId, testRunId],
  });

  expect((await findRun(database, { workspaceId, runId }))?.run).toMatchObject({
    status: 'ending',
  });
  expect(await endSheetRuns(database, { workspaceId, sheetId })).toEqual([]);
  expect(
    await startRun(database, {
      workspaceId,
      versionId,
      columnName: 'Work email',
      kind: 'full',
      rowIds,
      spendingLimitMicros: null,
    }),
  ).toEqual({ status: 'not_found' });
});

test('ends the runs of one list, whatever else changes them, and never those of another workspace', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, sheetId, runId } = run;
  const strange = await createWorkspace(database);
  expect(await endSheetRuns(database, { workspaceId: strange, sheetId })).toEqual([]);

  const [ended, isPaused] = await Promise.all([
    endSheetRuns(database, { workspaceId, sheetId }),
    changeRunStatus(database, {
      workspaceId,
      runId,
      revision: 1,
      from: 'running',
      to: 'paused',
      pauseReason: 'spending_limit',
    }),
  ]);

  expect(ended).toEqual([runId]);
  expect(typeof isPaused).toBe('boolean');
  expect((await findRun(database, { workspaceId, runId }))?.run.status).toBe('ending');
});

test('knows what the page for a new list shows', async () => {
  const workspaceId = await createWorkspace(database);
  const fields = ['name', 'industry'] as const;
  const second = await createLeadList(database, {
    workspaceId,
    name: 'Second',
    fields,
    leads: [
      { name: 'Ada', industry: 'Machinery' },
      { name: 'Bob', industry: 'machinery' },
      { name: 'Cleo', industry: 'Banking' },
    ],
  });
  const first = await createLeadList(database, { workspaceId, name: 'First', leads: [] });
  await indexWorkspaceChanges(database, { workspaceId });
  const live = { workspaceId, requestId: randomUUID(), name: 'Live', isLive: true };
  await createListOfLeads(database, { ...live, rules: peopleRules });

  expect(await findBuilderFacts(database, workspaceId)).toEqual({
    peopleCount: 3,
    companyCount: 0,
    listCount: 1,
    doNotContactCount: 0,
    lists: [
      { id: first.sheetId, name: 'First' },
      { id: second.sheetId, name: 'Second' },
    ],
    industries: ['Banking', 'machinery'],
  });
});

test('hides the build of a list from another workspace', async () => {
  const workspaceId = await createWorkspace(database);
  const { listId: sheetId } = await startTestBuild(database, { workspaceId });

  expect(await findListBuild(database, { workspaceId, sheetId })).toMatchObject({
    status: 'running',
  });
  expect(
    await findListBuild(database, { workspaceId: await createWorkspace(database), sheetId }),
  ).toBeNull();
  await database.update(sheets).set({ name: 'x' }).where(eq(sheets.id, sheetId));
});
