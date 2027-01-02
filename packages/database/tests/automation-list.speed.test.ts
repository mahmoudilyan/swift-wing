import { allowForSharedMachine } from '@swift-wing/database-testing';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { listWorkflows } from '../src/index.ts';
import { workflowEnrollments, workflowStepResults } from '../src/schema/index.ts';
import { createAutomation, define, make } from './automation-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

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
    const shown = await listWorkflows(database, {
      workspaceId,
      search: '',
      states: [],
      limit: 100,
      offset: 0,
      at: new Date(),
    });
    times.push(performance.now() - started);
    expect(shown.workflows[0]?.state).toMatchObject({ kind: 'failed', leadCount: 20 });
  }

  expect(Math.min(...times)).toBeLessThan(allowForSharedMachine(500));
});
