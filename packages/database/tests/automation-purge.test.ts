import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeAll, expect, test } from 'vitest';
import {
  claimDataSource,
  createWorkflowTest,
  deleteList,
  findWorkflow,
  findWorkflowStatistics,
  moveWorkflowTest,
  purgeSheet,
  purgeWorkflows,
} from '../src/index.ts';
import {
  runs,
  sheets,
  workflowEnrollments,
  workflowLookups,
  workflows,
  workflowTests,
} from '../src/schema/index.ts';
import {
  answerRun,
  createAutomation,
  define,
  deliverEvents,
  joinList,
  make,
  openSteps,
  startLookups,
} from './automation-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

beforeAll(async () => {
  await claimDataSource(database, { mode: 'live', at: new Date() });
});

async function openUsedList() {
  const workspaceId = await createWorkspace(database);
  const leads = [
    { name: 'Ada Lovelace', company: 'Engines' },
    { name: 'Grace Hopper', company: 'Compilers' },
  ];
  const { rowIds, sheetId } = await createLeadList(database, { workspaceId, leads });
  const definition = define({ type: 'lead_joins_list', sheetId }, [make.find()]);
  const { workflowId } = await createAutomation(database, { workspaceId, definition });
  await joinList(database, { workspaceId, sheetId, rowIds });
  await deliverEvents(database);
  await openSteps(database, workflowId);
  const runId = takeFirst(await startLookups(database, workflowId));
  await answerRun(database, { workspaceId, runId }, () => 'found');
  const created = await createWorkflowTest(database, {
    workspaceId,
    userId: 'user_1',
    requestId: randomUUID(),
    workflowId,
    definition: { ...definition, steps: [make.find('work_email', false)] },
    sheetId,
    rowId: takeFirst(rowIds),
  });
  if (created.status !== 'created') {
    throw new Error(created.status);
  }
  const { testId } = created;
  await moveWorkflowTest(database, { testId, at: new Date(), platformsSetUp: [] });
  return { workspaceId, sheetId, workflowId };
}

async function countRecords({
  sheetId,
  workflowId,
  workspaceId,
}: Awaited<ReturnType<typeof openUsedList>>) {
  return {
    lists: await database.$count(sheets, eq(sheets.id, sheetId)),
    runs: await database.$count(runs, eq(runs.sheetId, sheetId)),
    enrollments: await database.$count(
      workflowEnrollments,
      eq(workflowEnrollments.workflowId, workflowId),
    ),
    lookups: await database.$count(workflowLookups, eq(workflowLookups.sheetId, sheetId)),
    tests: await database.$count(workflowTests, eq(workflowTests.workspaceId, workspaceId)),
    workflows: await database.$count(workflows, eq(workflows.id, workflowId)),
  };
}

test('a list goes with its leads on their way, their lookups and tests, and keeps the workflow', async () => {
  const used = await openUsedList();
  expect(await countRecords(used)).toEqual({
    lists: 1,
    runs: 2,
    enrollments: 2,
    lookups: 2,
    tests: 1,
    workflows: 1,
  });

  await deleteList(database, used);
  const workflow = await findWorkflow(database, used);
  const read = workflow && (await findWorkflowStatistics(database, workflow, { at: new Date() }));
  expect(read?.state.kind).toBe('list_deleted');
  await database
    .update(runs)
    .set({ status: 'ended', pauseReason: null, finishedAt: new Date() })
    .where(eq(runs.sheetId, used.sheetId));

  expect(await purgeSheet(database, used)).toBe(true);
  expect(await countRecords(used)).toEqual({
    lists: 0,
    runs: 0,
    enrollments: 0,
    lookups: 0,
    tests: 0,
    workflows: 1,
  });
});

test('a workspace loses its workflows and nobody else does', async () => {
  const [used, kept] = [await openUsedList(), await openUsedList()];
  const before = await countRecords(kept);

  await purgeWorkflows(database, used.workspaceId);

  expect(await countRecords(used)).toMatchObject({ enrollments: 0, tests: 0, workflows: 0 });
  expect(await countRecords(kept)).toEqual(before);
});
