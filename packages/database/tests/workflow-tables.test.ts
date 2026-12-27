import { randomUUID } from 'node:crypto';
import { count, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  events,
  workflowBatches,
  workflowDigests,
  workflowEnrollments,
  workflowLookups,
  workflows,
  workflowSends,
  workflowStepResults,
  workflowTests,
} from '../src/schema/index.ts';
import { expectRefusal } from './expect-refusal.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';
import {
  createBatch,
  createEnrollmentFixture,
  createWorkflow,
  definition,
} from './workflow-fixture.ts';

const database = await openTestDatabase();

test('refuses an event that names more than 500 leads', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const event = { workspaceId, kind: 'lead_joined_list' as const };
  const rowIds = Array.from({ length: 501 }, () => randomUUID());

  await expectRefusal(database.insert(events).values({ ...event, rowIds }), 'events_rows');
  await expect(
    database.insert(events).values({ ...event, rowIds: rowIds.slice(1) }),
  ).resolves.toBeDefined();
});

test('dates an event when it happened, not when its transaction began', async () => {
  const { workspaceId } = await createSheetFixture(database);

  const [first, second] = await database.transaction(async (transaction) => {
    const record = async () =>
      takeFirst(
        await transaction
          .insert(events)
          .values({ workspaceId, kind: 'lead_joined_list' })
          .returning({ occurredAt: events.occurredAt }),
      ).occurredAt.getTime();
    const before = await record();
    await new Promise((resolve) => setTimeout(resolve, 20));
    return [before, await record()];
  });

  expect(second).toBeGreaterThan(first);
});

test('starts one batch per event, planned time and request', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const workflow = await createWorkflow(database, workspaceId);
  const scheduledFor = new Date('2026-12-28T06:00:00Z');
  const causes = [{ eventId: randomUUID() }, { scheduledFor }, { requestId: randomUUID() }];

  for (const cause of causes) {
    const created = await Promise.all(
      Array.from({ length: 5 }, () =>
        database
          .insert(workflowBatches)
          .values({ ...workflow, ...cause, leadCount: 1 })
          .onConflictDoNothing()
          .returning({ id: workflowBatches.id }),
      ),
    );
    expect(created.flat()).toHaveLength(1);
  }
});

test('refuses a batch without exactly one cause', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const workflow = await createWorkflow(database, workspaceId);
  const add = (cause: Partial<typeof workflowBatches.$inferInsert>) =>
    database.insert(workflowBatches).values({ ...workflow, ...cause, leadCount: 1 });

  await expectRefusal(add({}), 'workflow_batches_cause');
  await expectRefusal(
    add({ eventId: randomUUID(), requestId: randomUUID() }),
    'workflow_batches_cause',
  );
});

test('sends a lead through a workflow once at a time', async () => {
  const { workspaceId, sheetId, rowIds } = await createSheetFixture(database);
  const workflow = await createWorkflow(database, workspaceId);
  const rowId = takeFirst(rowIds);
  const batchIds = await Promise.all(
    Array.from({ length: 10 }, () => createBatch(database, workflow)),
  );
  const enroll = (batchId: string) =>
    database
      .insert(workflowEnrollments)
      .values({ ...workflow, workspaceId, sheetId, rowId, batchId })
      .onConflictDoNothing()
      .returning({ id: workflowEnrollments.id, batchId: workflowEnrollments.batchId });

  const enrolled = (await Promise.all(batchIds.map(enroll))).flat();
  const { id, batchId } = takeFirst(enrolled);
  expect(enrolled).toHaveLength(1);

  await database
    .update(workflowEnrollments)
    .set({ status: 'finished', finishedAt: new Date() })
    .where(eq(workflowEnrollments.id, id));
  expect(await enroll(batchId)).toEqual([]);
  expect(await enroll(await createBatch(database, workflow))).toHaveLength(1);
});

test('refuses an enrollment that mixes workspaces', async () => {
  const mine = await createEnrollmentFixture(database);
  const theirs = await createEnrollmentFixture(database);
  const enrollment = {
    workspaceId: mine.workspaceId,
    workflowId: mine.workflowId,
    versionId: mine.versionId,
    batchId: await createBatch(database, mine),
    sheetId: mine.sheetId,
    rowId: mine.rowId,
  };
  const add = (values: Partial<typeof workflowEnrollments.$inferInsert>) =>
    database.insert(workflowEnrollments).values({ ...enrollment, ...values });

  await expectRefusal(
    add({ workflowId: theirs.workflowId, versionId: theirs.versionId, rowId: randomUUID() }),
    'workflow_enrollments_workspace_id_workflow_id_workflows_workspa',
  );
  await expectRefusal(
    add({ sheetId: theirs.sheetId, rowId: theirs.rowId }),
    'workflow_enrollments_workspace_id_sheet_id_sheets_workspace_id_',
  );
  await expectRefusal(
    add({ versionId: theirs.versionId, rowId: randomUUID() }),
    'workflow_enrollments_workflow_id_version_id_workflow_versions_w',
  );
});

test('refuses an enrollment that ended without a time', async () => {
  const { enrollmentId } = await createEnrollmentFixture(database);

  await expectRefusal(
    database
      .update(workflowEnrollments)
      .set({ status: 'stopped' })
      .where(eq(workflowEnrollments.id, enrollmentId)),
    'workflow_enrollments_finished',
  );
});

test('plans a time only for a schedule that is on', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const at = new Date();
  const schedule = { startKind: 'schedule' as const, enabledSince: at };

  await expectRefusal(createWorkflow(database, workspaceId, schedule), 'workflows_schedule');
  await expectRefusal(
    createWorkflow(database, workspaceId, { nextStartAt: at }),
    'workflows_schedule',
  );
  const { workflowId } = await createWorkflow(database, workspaceId, {
    ...schedule,
    nextStartAt: at,
  });
  await expectRefusal(
    database.update(workflows).set({ deletedAt: at }).where(eq(workflows.id, workflowId)),
    'workflows_schedule',
  );
});

test('gives a step one result per lead and an attempt one send', async () => {
  const { enrollmentId, workflowId } = await createEnrollmentFixture(database);
  const result = { enrollmentId, workflowId, stepId: randomUUID() };
  const { id } = takeFirst(
    await database
      .insert(workflowStepResults)
      .values(result)
      .returning({ id: workflowStepResults.id }),
  );
  const send = { stepResultId: id, attempt: 1 };
  await database.insert(workflowSends).values(send);

  await expectRefusal(
    database.insert(workflowStepResults).values(result),
    'workflow_step_results_enrollmentId_stepId_unique',
  );
  await expectRefusal(
    database.insert(workflowSends).values(send),
    'workflow_sends_stepResultId_attempt_unique',
  );
  await expectRefusal(
    database.insert(workflowSends).values({ attempt: 1 }),
    'workflow_sends_owner',
  );
  await expectRefusal(
    database
      .update(workflowStepResults)
      .set({ status: 'failed', finishedAt: new Date() })
      .where(eq(workflowStepResults.id, id)),
    'workflow_step_results_failure',
  );
});

test('opens one grouped message per step', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const digest = { ...(await createWorkflow(database, workspaceId)), stepId: randomUUID() };

  const opened = await Promise.all(
    Array.from({ length: 5 }, () =>
      database
        .insert(workflowDigests)
        .values(digest)
        .onConflictDoNothing()
        .returning({ id: workflowDigests.id }),
    ),
  );

  expect(opened.flat()).toHaveLength(1);
});

test('runs one test per request and person', async () => {
  const { workspaceId, sheetId, rowIds } = await createSheetFixture(database);
  const requestId = randomUUID();
  const workflowTest = {
    workspaceId,
    sheetId,
    rowId: takeFirst(rowIds),
    requestId,
    userId: 'user_1',
    definition,
  };
  await database.insert(workflowTests).values(workflowTest);

  await expectRefusal(
    database.insert(workflowTests).values({ ...workflowTest, userId: 'user_2' }),
    'workflow_tests_workspaceId_requestId_unique',
  );
  await expectRefusal(
    database.insert(workflowTests).values({ ...workflowTest, requestId: randomUUID() }),
    'workflow_tests_one_running',
  );
});

test('deletes the whole history of a workflow, also grouped messages', async () => {
  const { enrollmentId, workflowId, versionId, sheetId, rowId } =
    await createEnrollmentFixture(database);
  const stepId = randomUUID();
  const digest = takeFirst(
    await database
      .insert(workflowDigests)
      .values({ workflowId, versionId, stepId })
      .returning({ id: workflowDigests.id }),
  );
  const result = takeFirst(
    await database
      .insert(workflowStepResults)
      .values({ enrollmentId, workflowId, stepId, digestId: digest.id })
      .returning({ id: workflowStepResults.id }),
  );
  await database.insert(workflowSends).values({ digestId: digest.id, attempt: 1 });
  await database
    .insert(workflowLookups)
    .values({ stepResultId: result.id, sheetId, rowId, output: 'work_email' });

  await database.delete(workflows).where(eq(workflows.id, workflowId));

  expect(
    await database
      .select({ total: count() })
      .from(workflowStepResults)
      .where(eq(workflowStepResults.workflowId, workflowId)),
  ).toEqual([{ total: 0 }]);
});
