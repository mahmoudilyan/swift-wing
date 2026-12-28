import { randomUUID } from 'node:crypto';
import type { WorkflowStep } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { beforeAll, expect, test } from 'vitest';
import {
  addToDoNotContact,
  claimDataSource,
  deleteWorkflow,
  hasOpenLookups,
  openStep,
  saveWorkflow,
  startLookupRun,
  switchWorkflow,
  wakeSettledLookups,
} from '../src/index.ts';
import {
  audienceAdditions,
  dataSource,
  events,
  lookups,
  notices,
  runCells,
  runs,
  sheetRows,
  workflowRuns,
} from '../src/schema/index.ts';
import { createAudience } from './audience-fixture.ts';
import {
  answerRun,
  countByStatus,
  createAutomation,
  define,
  deliverEvents,
  everyPlatform,
  joinList,
  listEnrollments,
  listResults,
  make,
  openSteps,
  startLookups,
} from './automation-fixture.ts';
import { makeLive } from './enriched-list.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const dayMs = 24 * 60 * 60_000;

beforeAll(async () => {
  await claimDataSource(database, { mode: 'live', at: new Date() });
});

function createLeads(total: number, lead: TestLead = {}): TestLead[] {
  return Array.from({ length: total }, (_, index) => ({
    name: `Ada Lovelace${String(index)}`,
    company: `Company ${String(index)}`,
    ...lead,
  }));
}

async function start(
  steps: WorkflowStep[] | ((lists: { otherId: string }) => WorkflowStep[]),
  { leads = createLeads(1) }: { leads?: TestLead[] } = {},
) {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, { workspaceId, leads });
  const other = await createLeadList(database, {
    workspaceId,
    name: 'Other',
    fields: ['name'],
    leads: [],
  });
  const definition = define(
    { type: 'lead_joins_list', sheetId: list.sheetId },
    typeof steps === 'function' ? steps({ otherId: other.sheetId }) : steps,
  );
  const workflow = await createAutomation(database, { workspaceId, definition });
  await joinList(database, list);
  await deliverEvents(database);
  return { ...workflow, list, otherId: other.sheetId, definition };
}

async function findStatuses(workflowId: string) {
  return countByStatus(await listEnrollments(database, workflowId));
}

test('takes each lead down its own path', async () => {
  const yes = make.wait();
  const no = make.wait();
  const { workflowId } = await start([make.ifElse([make.rule()], [yes], [no])], {
    leads: [{ job_title: 'Owner' }, {}],
  });

  const opened = await openSteps(database, workflowId);

  expect(opened.map(({ kind }) => kind)).toEqual(['wait', 'wait']);
  const steps = (await listEnrollments(database, workflowId)).map((lead) => lead.currentStepId);
  expect(new Set(steps)).toEqual(new Set([yes.id, no.id]));
});

test('lets a lead finish the version it started on', async () => {
  const wait = make.wait({ kind: 'duration', amount: 3, unit: 'days' });
  const { definition, workflowId, workspaceId } = await start([wait]);
  const [first] = await openSteps(database, workflowId);
  const saved = await saveWorkflow(database, {
    workspaceId,
    workflowId,
    userId: 'user_2',
    baseVersion: 1,
    definition: { ...definition, steps: [make.webhook()] },
    findProblems: () => [],
  });
  await switchWorkflow(database, {
    workspaceId,
    workflowId,
    enabled: false,
    findProblems: () => [],
  });

  const early = await openSteps(database, workflowId, { at: new Date(Date.now() + 2 * dayMs) });
  const due = await openSteps(database, workflowId, { at: new Date(Date.now() + 3 * dayMs) });

  expect(first).toMatchObject({ kind: 'wait' });
  expect(saved).toEqual({ status: 'saved', version: 2, onTheirWay: 1 });
  expect(early).toMatchObject([{ kind: 'wait' }]);
  expect(due).toEqual([{ kind: 'ended' }]);
  expect(await findStatuses(workflowId)).toEqual({ finished: 1 });
});

test('looks 120 leads up in one run, and each goes on with its own answer', async () => {
  const { list, workflowId, workspaceId } = await start([make.find()], {
    leads: createLeads(120),
  });
  expect(await openSteps(database, workflowId)).toHaveLength(120);

  const starts = await Promise.all([
    startLookups(database, workflowId),
    startLookups(database, workflowId),
  ]);
  const runIds = starts.flat();
  const runId = takeFirst(runIds);
  expect(runIds).toHaveLength(1);
  expect(await hasOpenLookups(database, new Date())).toBe(true);
  expect(await wakeSettledLookups(database, { at: new Date(), limit: 500 })).toEqual([]);

  const failing = new Set(list.rowIds.slice(0, 2));
  const missing = new Set(list.rowIds.slice(2, 5));
  await answerRun(database, { workspaceId, runId }, (rowId) => {
    if (failing.has(rowId)) {
      return 'error';
    }
    return missing.has(rowId) ? 'not_found' : 'found';
  });

  expect(await wakeSettledLookups(database, { at: new Date(), limit: 500 })).toHaveLength(120);
  await openSteps(database, workflowId);
  expect(await findStatuses(workflowId)).toEqual({ finished: 118, stopped: 2 });
  const results = await listResults(database, workflowId);
  expect(results.filter(({ outcome }) => outcome === 'found')).toHaveLength(115);
  expect(results.filter(({ outcome }) => outcome === 'not_found')).toHaveLength(3);
  expect(results.filter(({ failureCode }) => failureCode === 'lookup_failed')).toHaveLength(2);
  expect(
    await database.select().from(notices).where(eq(notices.workspaceId, workspaceId)),
  ).toHaveLength(1);
});

test('looks nothing up for a lead that has a value, or on a list without a company', async () => {
  const filled = await start([make.find()], {
    leads: [{ name: 'Ada', company: 'Acme', work_email: 'ada@acme.example' }],
  });
  await openSteps(database, filled.workflowId);

  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, {
    workspaceId,
    fields: ['name'],
    leads: [{ name: 'Ada' }],
  });
  const definition = define({ type: 'lead_joins_list', sheetId: list.sheetId }, [make.find()]);
  const { workflowId } = await createAutomation(database, { workspaceId, definition });
  await joinList(database, list);
  await deliverEvents(database);
  await openSteps(database, workflowId);

  expect(await listResults(database, filled.workflowId)).toMatchObject([
    { status: 'passed', outcome: 'already_had' },
  ]);
  expect(await startLookups(database, filled.workflowId)).toEqual([]);
  expect(await startLookups(database, workflowId)).toEqual([]);
  expect(await listResults(database, workflowId)).toMatchObject([
    { failureCode: 'no_input_column', failureDetail: { property: 'company' } },
  ]);
  expect(await findStatuses(workflowId)).toEqual({ stopped: 1 });
});

test('waits for a run that already looks the lead up, and pays nothing twice', async () => {
  const first = await start([make.find()], { leads: createLeads(2) });
  const { list, workspaceId } = first;
  await openSteps(database, first.workflowId);
  const runId = takeFirst(await startLookups(database, first.workflowId));
  const second = await createAutomation(database, { workspaceId, definition: first.definition });
  await joinList(database, list);
  await deliverEvents(database);
  await openSteps(database, second.workflowId);

  expect(await startLookups(database, second.workflowId)).toEqual([]);
  await answerRun(database, { workspaceId, runId }, () => 'found');
  await openSteps(database, second.workflowId);

  expect(await findStatuses(second.workflowId)).toEqual({ finished: 2 });
  expect(await database.select().from(lookups).where(eq(lookups.runId, runId))).toHaveLength(2);
  expect(
    await database
      .select()
      .from(workflowRuns)
      .where(eq(workflowRuns.workflowId, second.workflowId)),
  ).toEqual([]);
});

test('stops the leads of a run that somebody ended', async () => {
  const { workflowId } = await start([make.find()]);
  await openSteps(database, workflowId);
  const runId = takeFirst(await startLookups(database, workflowId));
  await database.update(runs).set({ status: 'ended' }).where(eq(runs.id, runId));
  await database.update(runCells).set({ heldColumnId: null }).where(eq(runCells.runId, runId));

  const [enrollment] = await listEnrollments(database, workflowId);
  expect(await wakeSettledLookups(database, { at: new Date(), limit: 500 })).toContain(
    enrollment?.id,
  );
  await openSteps(database, workflowId);

  expect(await listResults(database, workflowId)).toMatchObject([
    { failureCode: 'lookup_ended', status: 'failed' },
  ]);
});

test('leaves lookups alone once their workflow is deleted', async () => {
  const { workflowId, workspaceId } = await start([make.find()]);
  await openSteps(database, workflowId);
  const runId = takeFirst(await startLookups(database, workflowId));

  const deleted = await deleteWorkflow(database, { workspaceId, workflowId });

  expect(deleted).toMatchObject({ runIds: [runId] });
  expect(deleted?.enrollmentIds).toHaveLength(1);
  expect(await findStatuses(workflowId)).toEqual({ cancelled: 1 });
});

test('starts no second run when a group is taken again', async () => {
  const { workflowId, definition, list, workspaceId } = await start([make.find()]);
  await openSteps(database, workflowId);
  await startLookups(database, workflowId);
  const [enrollment] = await listEnrollments(database, workflowId);

  const again = await startLookupRun(database, {
    workspaceId,
    workflowId,
    versionId: enrollment?.versionId ?? '',
    stepId: takeFirst(definition.steps).id,
    sheetId: list.sheetId,
    output: 'work_email',
    at: new Date(),
  });

  expect(again).toEqual({ runIds: [], enrollmentIds: [] });
});

test('copies a lead to another list once and takes it out of its own, then goes on', async () => {
  const { list, otherId, workflowId, workspaceId } = await start(({ otherId: sheetId }) => [
    make.addTo(sheetId),
    make.addTo(sheetId),
    make.takeOut(sheetId),
    make.takeOut(sheetId),
    make.addTo(sheetId),
  ]);
  const definition = define({ type: 'lead_joins_list', sheetId: list.sheetId }, [
    make.takeOut(list.sheetId),
    make.wait(),
  ]);
  const leaving = await createAutomation(database, { workspaceId, definition });
  await joinList(database, list);
  await deliverEvents(database);

  await openSteps(database, workflowId);
  const [left] = await openSteps(database, leaving.workflowId);
  const later = new Date(Date.now() + 4 * dayMs);
  await openSteps(database, leaving.workflowId, { at: later });

  expect((await listResults(database, workflowId)).map(({ outcome }) => outcome)).toEqual([
    'added',
    'already_there',
    'taken_out',
    'already_gone',
    'added',
  ]);
  expect(await listRowsByField(database, otherId)).toEqual([
    { name: 'Ada Lovelace0', company: 'Company 0' },
  ]);
  expect(await listRowsByField(database, list.sheetId)).toEqual([]);
  expect(left).toMatchObject({ kind: 'wait' });
  expect(await findStatuses(leaving.workflowId)).toEqual({ finished: 1 });
  const caused = await database.select().from(events).where(eq(events.workflowId, workflowId));
  expect(caused.map(({ kind, depth }) => [kind, depth])).toEqual([
    ['lead_joined_list', 1],
    ['lead_left_list', 1],
    ['lead_joined_list', 1],
  ]);
});

test('stops at a list that is live or gone, and drops a lead that was deleted', async () => {
  const live = await start(({ otherId }) => [make.addTo(otherId)]);
  await makeLive(database, live.otherId);
  const gone = await start([make.addTo(randomUUID())]);
  const deleted = await start([make.wait()]);
  await database
    .update(sheetRows)
    .set({ deletedAt: new Date() })
    .where(eq(sheetRows.sheetId, deleted.list.sheetId));

  for (const { workflowId } of [live, gone, deleted]) {
    await openSteps(database, workflowId);
  }

  const codes = [];
  for (const { workflowId } of [live, gone]) {
    codes.push(...(await listResults(database, workflowId)).map((result) => result.failureCode));
  }
  expect(codes).toEqual(['live_list', 'list_deleted']);
  expect(await findStatuses(deleted.workflowId)).toEqual({ cancelled: 1 });
});

test('adds a lead to an audience once, and takes it out when it leaves the list', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, { workspaceId, leads: createLeads(2) });
  const { audienceId } = await createAudience(database, workspaceId);
  const definition = define({ type: 'lead_joins_list', sheetId: list.sheetId }, [
    make.audience(audienceId, true),
    make.audience(audienceId, true),
    make.audience(randomUUID()),
  ]);
  const { workflowId } = await createAutomation(database, { workspaceId, definition });
  const listAdded = () =>
    database.select().from(audienceAdditions).where(eq(audienceAdditions.audienceId, audienceId));
  await joinList(database, list);
  await deliverEvents(database);
  await openSteps(database, workflowId);

  expect(await listAdded()).toHaveLength(2);
  const outcomes = (await listResults(database, workflowId)).map(
    ({ outcome, failureCode }) => outcome ?? failureCode,
  );
  expect(outcomes.toSorted()).toEqual([
    'added',
    'added',
    'already_there',
    'already_there',
    'audience_deleted',
    'audience_deleted',
  ]);

  await database.insert(events).values({
    workspaceId,
    kind: 'lead_left_list',
    sheetId: list.sheetId,
    rowIds: list.rowIds.slice(0, 1),
  });
  await deliverEvents(database);
  expect((await listAdded()).map(({ rowId }) => rowId)).toEqual(list.rowIds.slice(1));
});

test('sends nobody anywhere who may not be contacted, and no sample data', async () => {
  const lead = { name: 'Ada', company: 'Acme', work_email: 'ada@acme.example' };
  const workspaceId = await createWorkspace(database);
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'email', key: lead.work_email }],
  });
  const list = await createLeadList(database, { workspaceId, leads: [lead] });
  const { audienceId } = await createAudience(database, workspaceId);
  const definition = define({ type: 'by_hand', sheetId: list.sheetId }, [
    make.audience(audienceId),
    make.slack('group'),
  ]);
  const start = { type: 'lead_joins_list', sheetId: list.sheetId } as const;
  const run = async () => {
    const { workflowId } = await createAutomation(database, {
      workspaceId,
      definition: { ...definition, start },
    });
    await joinList(database, list);
    await deliverEvents(database);
    await openSteps(database, workflowId);
    return (await listResults(database, workflowId)).map(({ outcome }) => outcome);
  };

  expect(await run()).toEqual(['do_not_contact', 'do_not_contact']);
  await database.update(dataSource).set({ dataKind: 'sample' });
  expect(await run()).toEqual(['sample', 'sample']);
  await database.update(dataSource).set({ dataKind: 'live' });
  expect(await database.select().from(audienceAdditions)).not.toContainEqual(
    expect.objectContaining({ audienceId }),
  );
});

test('answers for an enrollment that is over or was never there', async () => {
  const ended = await openStep(database, {
    enrollmentId: randomUUID(),
    at: new Date(),
    platformsSetUp: everyPlatform,
  });
  expect(ended).toEqual({ kind: 'ended' });
});
