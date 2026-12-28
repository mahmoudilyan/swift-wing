import { randomUUID } from 'node:crypto';
import type { WorkflowStep } from '@swift-wing/shared';
import { eq, sql } from 'drizzle-orm';
import { beforeAll, expect, test } from 'vitest';
import {
  claimDataSource,
  claimSend,
  createWorkflow,
  findStepFailures,
  findWorkflow,
  findWorkflowStatistics,
  listLeadOptions,
  listWorkflows,
  purgeDeletedWorkflows,
  purgeEvents,
  purgeWorkflows,
  readWorkflowContext,
  readWorkflowOptions,
  saveSend,
  saveWorkflow,
  sendStepAgain,
} from '../src/index.ts';
import {
  dataSource,
  events,
  runs,
  workflowEnrollments,
  workflows,
  workflowStepResults,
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
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const dayMs = 24 * 60 * 60_000;
const settings = {
  platformsSetUp: everyPlatform,
  webhooks: { setUp: true, allowsPrivate: false },
};

beforeAll(async () => {
  await claimDataSource(database, { mode: 'live', at: new Date() });
});

async function start(steps: WorkflowStep[], leads = 6) {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, {
    workspaceId,
    name: 'Clinic owners',
    leads: Array.from({ length: leads }, (_, index) => ({
      name: `Lead ${String(index)}`,
      company: `Company ${String(index)}`,
    })),
  });
  const definition = define({ type: 'lead_joins_list', sheetId: list.sheetId }, steps);
  const reference = await createAutomation(database, { workspaceId, definition });
  await joinList(database, list);
  await deliverEvents(database);
  return { ...reference, list, definition, reference };
}

async function sendAll(workflowId: string, isRefused: (rowId: string) => boolean) {
  const sentTo: string[] = [];
  for (const step of await openSteps(database, workflowId)) {
    if (step.kind === 'send') {
      const { stepResultId } = step;
      const at = new Date();
      const claimed = await claimSend(database, {
        stepResultId,
        at,
        platformsSetUp: everyPlatform,
        canSign: true,
      });
      if (claimed.kind === 'send') {
        const { rowId } = claimed.lead;
        sentTo.push(rowId);
        await saveSend(database, {
          stepResultId,
          at,
          sendId: claimed.sendId,
          answer: isRefused(rowId)
            ? {
                status: 'refused',
                verdict: { kind: 'fail', code: 'address_refused', detail: { httpStatus: 400 } },
              }
            : { status: 'sent', verdict: { kind: 'pass', outcome: 'sent' } },
        });
      }
    }
  }
  return sentTo;
}

async function readState(reference: { workspaceId: string; workflowId: string }) {
  const workflow = await findWorkflow(database, reference);
  if (workflow === undefined) {
    throw new Error('The workflow is missing');
  }
  return findWorkflowStatistics(database, workflow, { at: new Date() });
}

function list(workspaceId: string, change: Partial<Parameters<typeof listWorkflows>[1]> = {}) {
  return listWorkflows(database, {
    workspaceId,
    search: '',
    states: [],
    limit: 100,
    offset: 0,
    at: new Date(),
    ...change,
  });
}

test('counts the refused leads, and sends exactly those again on the newest version', async () => {
  const hook = make.webhook();
  const { definition, list: leads, reference, workflowId } = await start([hook], 96);
  const refused = leads.rowIds.slice(0, 6);
  await sendAll(workflowId, (rowId) => refused.includes(rowId));
  const step = { ...reference, stepId: hook.id };
  const page = { at: new Date(), limit: 4, offset: 0 };

  const failures = await findStepFailures(database, { ...step, ...page });
  expect(failures).toMatchObject({
    reached: 96,
    failed: 6,
    reasons: [{ code: 'address_refused', detail: { httpStatus: 400 }, count: 6 }],
  });
  const missing = failures?.leads.map(({ rowId }) => rowId) ?? [];
  expect(missing).toHaveLength(4);
  expect(refused).toEqual(expect.arrayContaining(missing));
  expect(await readState(reference)).toMatchObject({
    state: { kind: 'failed', failedStepId: hook.id, leadCount: 6 },
    statistics: {
      started: 96,
      finished: 90,
      steps: { [hook.id]: { reached: 96, yes: 0, no: 0, failed: 6 } },
    },
  });

  const fixed = { ...definition, steps: [{ ...hook, url: 'https://hooks.example.com/other' }] };
  await saveWorkflow(database, {
    ...reference,
    userId: 'user_1',
    baseVersion: 1,
    definition: fixed,
    findProblems: () => [],
  });
  expect(await sendStepAgain(database, { ...step, version: 1 })).toEqual({ status: 'changed' });
  const pressed = await Promise.all([
    sendStepAgain(database, { ...step, version: 2 }),
    sendStepAgain(database, { ...step, version: 2 }),
  ]);
  expect(pressed.map((result) => ('sent' in result ? result.sent : -1)).toSorted()).toEqual([0, 6]);
  const again = await sendAll(workflowId, () => false);

  expect(again.toSorted()).toEqual(refused.toSorted());
  expect(countByStatus(await listEnrollments(database, workflowId))).toEqual({ finished: 96 });
  const results = await listResults(database, workflowId);
  expect(results.filter(({ attempt }) => attempt === 2)).toHaveLength(6);
  expect((await readState(reference)).state).toMatchObject({ kind: 'finished' });
});

test('says how many leads are still on their way when others stopped', async () => {
  const { list: leads, reference, workflowId } = await start([make.webhook(), make.wait()], 6);
  const refused = leads.rowIds.slice(0, 2);
  await sendAll(workflowId, (rowId) => refused.includes(rowId));

  expect((await readState(reference)).state).toMatchObject({
    kind: 'failed',
    leadCount: 2,
    onTheirWay: 4,
  });
});

test('leaves out deleted leads and forgets a step that is gone', async () => {
  const hook = make.webhook();
  const { definition, list: leads, reference, workflowId } = await start([hook], 2);
  await sendAll(workflowId, () => true);
  await leads.remove(0);
  const step = { ...reference, stepId: hook.id };

  expect(await sendStepAgain(database, { ...step, version: 1 })).toEqual({
    status: 'sent',
    sent: 1,
    skipped: 1,
  });
  await sendAll(workflowId, () => true);
  await saveWorkflow(database, {
    ...reference,
    userId: 'user_1',
    baseVersion: 1,
    definition: { ...definition, steps: [make.wait()] },
    findProblems: () => [],
  });

  expect(await sendStepAgain(database, { ...step, version: 2 })).toEqual({
    status: 'step_removed',
  });
  expect(countByStatus(await listEnrollments(database, workflowId))).toEqual({ cancelled: 2 });
  expect((await readState(reference)).state.kind).not.toBe('failed');
});

test('keeps failures of another workspace apart', async () => {
  const hook = make.webhook();
  const { reference, workflowId } = await start([hook], 1);
  await sendAll(workflowId, () => true);
  const foreign = {
    ...reference,
    workspaceId: await createWorkspace(database),
    stepId: hook.id,
  };

  expect(
    await findStepFailures(database, { ...foreign, at: new Date(), limit: 25, offset: 0 }),
  ).toBeUndefined();
  expect(await sendStepAgain(database, { ...foreign, version: 1 })).toEqual({
    status: 'not_found',
  });
  expect(await list(foreign.workspaceId)).toEqual({
    total: 0,
    inUse: 0,
    matching: 0,
    workflows: [],
  });
});

test('sums what the lookups of a workflow cost', async () => {
  const { reference, workflowId, workspaceId } = await start([make.find()], 3);
  await openSteps(database, workflowId);
  expect((await readState(reference)).state).toMatchObject({ kind: 'running', leadCount: 3 });
  const runId = takeFirst(await startLookups(database, workflowId));
  await database
    .update(runs)
    .set({ status: 'paused', pauseReason: 'workspace_allowance' })
    .where(eq(runs.id, runId));
  expect((await readState(reference)).state).toMatchObject({ kind: 'no_credits', leadCount: 3 });
  await database.update(runs).set({ pauseReason: 'spending_limit' }).where(eq(runs.id, runId));
  expect((await readState(reference)).state).toMatchObject({ kind: 'running', leadCount: 3 });
  await database
    .update(runs)
    .set({ status: 'running', pauseReason: null })
    .where(eq(runs.id, runId));
  await answerRun(database, { workspaceId, runId }, () => 'found');
  await openSteps(database, workflowId);

  const { state, statistics } = await readState(reference);
  expect(state).toMatchObject({ kind: 'finished', at: statistics.lastFinishedAt });
  expect(statistics.creditMicros).toBe(2700);
  expect(await list(workspaceId)).toMatchObject({
    total: 1,
    inUse: 1,
    workflows: [{ id: workflowId, leadCount: 3, creditMicros: 2700, enabled: true }],
  });
});

test('says until when leads wait, and filters and searches workflows', async () => {
  const { list: leads, workflowId, workspaceId } = await start([make.wait()], 2);
  await openSteps(database, workflowId);
  const definition = define({ type: 'by_hand', sheetId: null }, []);
  await createAutomation(database, { workspaceId, definition, name: '100% new', isOn: false });

  const { workflows: shown } = await list(workspaceId, { states: ['on'] });
  expect(shown).toHaveLength(1);
  expect(shown[0]).toMatchObject({ state: { kind: 'waiting', leadCount: 2 } });
  expect(Date.parse(shown[0]?.state.at ?? '')).toBeGreaterThan(Date.now() + 2 * dayMs);
  expect(await list(workspaceId, { search: '0%' })).toMatchObject({
    total: 2,
    matching: 1,
    workflows: [{ name: '100% new', enabled: false, state: { kind: 'not_run' } }],
  });
  expect(await list(workspaceId, { states: ['failed'] })).toMatchObject({ matching: 0 });
  expect(await list(workspaceId, { states: ['off', 'failed'] })).toMatchObject({ matching: 1 });

  await database.execute(sql`update sheets set deleted_at = now() where id = ${leads.sheetId}`);
  expect((await list(workspaceId, { states: ['on'] })).workflows[0]?.state.kind).toBe(
    'list_deleted',
  );
});

test('creates a workflow once for a request, and lets only one of two saves through', async () => {
  const workspaceId = await createWorkspace(database);
  const requestId = randomUUID();
  const definition = define({ type: 'by_hand', sheetId: null }, [make.wait()]);
  const request = { workspaceId, userId: 'user_1', requestId, name: 'Follow up', definition };
  await Promise.all([createWorkflow(database, request), createWorkflow(database, request)]);
  const foreign = { ...request, workspaceId: await createWorkspace(database) };
  expect(await createWorkflow(database, foreign)).toMatchObject({ status: 'other_workspace' });

  const save = (steps: WorkflowStep[]) =>
    saveWorkflow(database, {
      workspaceId,
      workflowId: requestId,
      userId: 'user_1',
      baseVersion: 1,
      definition: { ...definition, steps },
      findProblems: () => [],
    });
  expect(await save(definition.steps)).toEqual({ status: 'saved', version: 1, onTheirWay: 0 });
  const changed = [make.wait(), make.webhook()];
  const statuses = (await Promise.all([save(changed), save([])])).map(({ status }) => status);

  expect(statuses.toSorted()).toEqual(['changed', 'saved']);
  expect(await findWorkflow(database, { workspaceId, workflowId: requestId })).toMatchObject({
    version: 2,
    name: 'Follow up',
    enabled: false,
  });
});

test('describes lists, audiences, accounts and prices for the panels', async () => {
  const workspaceId = await createWorkspace(database, 5000);
  const leads = await createLeadList(database, {
    workspaceId,
    leads: [{ name: 'Ada Lovelace', company: 'Engines' }, { name: 'Grace' }, {}],
  });
  await createAudience(database, workspaceId);
  const request = { ...settings, workspaceId, at: new Date() };

  const context = await readWorkflowContext(database, request);
  const options = await readWorkflowOptions(database, { ...request, signingSecret: 'whsec_x' });

  expect(context).toMatchObject({
    isSample: false,
    lists: [{ id: leads.sheetId, live: false }],
    audiences: [{ platforms: [{ platform: 'linkedin', state: 'not_connected' }] }],
    accounts: { hubspot: { state: 'not_connected' }, slack: { state: 'not_connected' } },
  });
  expect(context.lists[0]?.columns[0]).toMatchObject({ field: 'name', output: null });
  expect(options).toMatchObject({
    ads: { state: 'not_connected' },
    webhooks: { setUp: true, allowsPrivate: false, signingSecret: 'whsec_x' },
    plan: { left: 5 },
  });
  expect(options.find['work_email']).toMatchObject({ setUp: true });
  const search = (text: string) =>
    listLeadOptions(database, { workspaceId, sheetId: leads.sheetId, search: text });
  expect(await search('')).toHaveLength(3);
  expect(await search('engine')).toEqual([
    { rowId: leads.rowIds[0], name: 'Ada Lovelace', company: 'Engines' },
  ]);
  const foreign = await createWorkspace(database);
  expect(
    await listLeadOptions(database, { workspaceId: foreign, sheetId: leads.sheetId, search: '' }),
  ).toEqual([]);
  await database.update(dataSource).set({ dataKind: 'sample' });
  expect((await readWorkflowContext(database, request)).isSample).toBe(true);
  await database.update(dataSource).set({ dataKind: 'live' });
});

test('removes old workflows and events with everything that belongs to them', async () => {
  const old = await start([make.find(), make.slack('group')], 2);
  await openSteps(database, old.workflowId);
  await startLookups(database, old.workflowId);
  const kept = await start([make.wait()], 1);
  await openSteps(database, kept.workflowId);
  const before = new Date(Date.now() - 30 * dayMs);
  await database
    .update(workflows)
    .set({ deletedAt: new Date(Date.now() - 31 * dayMs) })
    .where(eq(workflows.id, old.workflowId));
  await database
    .update(events)
    .set({ deliveredAt: new Date(Date.now() - 31 * dayMs) })
    .where(eq(events.workspaceId, old.workspaceId));

  await purgeDeletedWorkflows(database, { before });
  await purgeEvents(database, { before });

  expect(await listEnrollments(database, old.workflowId)).toEqual([]);
  expect(await listEnrollments(database, kept.workflowId)).toHaveLength(1);
  const eventsOf = (workspaceId: string) =>
    database.$count(events, eq(events.workspaceId, workspaceId));
  expect(await eventsOf(old.workspaceId)).toBe(0);
  expect(await eventsOf(kept.workspaceId)).toBe(1);

  await purgeWorkflows(database, kept.workspaceId);
  expect(await database.$count(workflows, eq(workflows.id, kept.workflowId))).toBe(0);
});

test('lists 100 workflows with 500,000 step results within half a second', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, { workspaceId, leads: [] });
  const steps = Array.from({ length: 5 }, () => make.wait());
  const definition = define({ type: 'lead_joins_list', sheetId }, steps);
  for (let index = 0; index < 100; index += 1) {
    await createAutomation(database, { workspaceId, definition });
  }
  await database.execute(sql`
    insert into sheet_rows (id, sheet_id, position, values)
    select uuidv7(), ${sheetId}, number, '{}' from generate_series(1, 1000) as number`);
  await database.execute(sql`
    insert into workflow_batches (workflow_id, version_id, request_id, lead_count)
    select workflow_id, id, uuidv7(), 1000 from workflow_versions
    where workflow_id in (select id from workflows where workspace_id = ${workspaceId})`);
  await database.execute(sql`
    insert into workflow_enrollments
      (workspace_id, workflow_id, version_id, batch_id, sheet_id, row_id, status, finished_at)
    select ${workspaceId}, batch.workflow_id, batch.version_id, batch.id, ${sheetId}, line.id,
      (case when line.position % 50 = 0 then 'stopped' else 'finished' end)::enrollment_status, now()
    from workflow_batches as batch
    join workflows as workflow
      on workflow.id = batch.workflow_id and workflow.workspace_id = ${workspaceId}
    cross join sheet_rows as line where line.sheet_id = ${sheetId}`);
  await database.execute(sql`
    insert into workflow_step_results
      (enrollment_id, workflow_id, step_id, status, outcome, failure_code, finished_at)
    select enrollment.id, enrollment.workflow_id, step.id::uuid,
      (case when enrollment.status = 'stopped' and step.number = 5
        then 'failed' else 'passed' end)::step_result_status,
      case when enrollment.status = 'stopped' and step.number = 5 then null else 'waited' end,
      case when enrollment.status = 'stopped' and step.number = 5 then 'refused' end, now()
    from workflow_enrollments as enrollment
    cross join unnest(${sql.param(steps.map(({ id }) => id))}::text[])
      with ordinality as step(id, number)
    where enrollment.workspace_id = ${workspaceId}`);
  await database.execute(sql`analyze`);
  expect(
    await database.$count(workflowEnrollments, eq(workflowEnrollments.workspaceId, workspaceId)),
  ).toBe(100_000);
  expect(await database.$count(workflowStepResults)).toBeGreaterThanOrEqual(500_000);

  const times = [];
  for (let round = 0; round < 5; round += 1) {
    const started = performance.now();
    const shown = await list(workspaceId);
    times.push(performance.now() - started);
    expect(shown.workflows[0]?.state).toMatchObject({ kind: 'failed', leadCount: 20 });
  }

  expect(Math.min(...times)).toBeLessThan(500);
});
