import { randomUUID } from 'node:crypto';
import type { WorkflowDefinition } from '@swift-wing/shared';
import type { Database } from '../src/create-database.ts';
import {
  workflowBatches,
  workflowEnrollments,
  workflows,
  workflowVersions,
} from '../src/schema/index.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';

export const definition: WorkflowDefinition = {
  schema: 1,
  timeZone: 'Europe/Berlin',
  start: { type: 'by_hand', sheetId: null },
  steps: [],
};

export async function createWorkflow(
  database: Database,
  workspaceId: string,
  values: Partial<typeof workflows.$inferInsert> = {},
) {
  const workflow = takeFirst(
    await database
      .insert(workflows)
      .values({
        workspaceId,
        name: 'New leads',
        startKind: 'lead_joins_list',
        createdBy: 'user_1',
        ...values,
      })
      .returning({ id: workflows.id }),
  );
  const version = takeFirst(
    await database
      .insert(workflowVersions)
      .values({ workflowId: workflow.id, number: 1, definition, createdBy: 'user_1' })
      .returning({ id: workflowVersions.id }),
  );
  return { workflowId: workflow.id, versionId: version.id };
}

export async function createBatch(
  database: Database,
  workflow: { workflowId: string; versionId: string },
) {
  return takeFirst(
    await database
      .insert(workflowBatches)
      .values({ ...workflow, requestId: randomUUID(), leadCount: 1 })
      .returning({ id: workflowBatches.id }),
  ).id;
}

export async function createEnrollmentFixture(database: Database) {
  const { workspaceId, sheetId, rowIds, versionId, emailColumnId } =
    await createSheetFixture(database);
  const workflow = await createWorkflow(database, workspaceId);
  const enrollment = {
    ...workflow,
    workspaceId,
    sheetId,
    rowId: takeFirst(rowIds),
    batchId: await createBatch(database, workflow),
  };
  const { id } = takeFirst(
    await database
      .insert(workflowEnrollments)
      .values(enrollment)
      .returning({ id: workflowEnrollments.id }),
  );
  return { ...enrollment, enrollmentId: id, waterfallId: versionId, emailColumnId };
}
