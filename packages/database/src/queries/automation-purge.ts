import { and, asc, eq, lt, ne } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { events, workflows, workflowTests } from '../schema/index.ts';

type Before = { before: Date };

async function deleteWorkflows(database: Database, workflowIds: readonly string[]) {
  for (const id of workflowIds) {
    await database.delete(workflows).where(eq(workflows.id, id));
  }
}

export async function purgeDeletedWorkflows(database: Database, { before }: Before): Promise<void> {
  const old = await database
    .select({ id: workflows.id })
    .from(workflows)
    .where(lt(workflows.deletedAt, before))
    .orderBy(asc(workflows.id));
  await deleteWorkflows(
    database,
    old.map(({ id }) => id),
  );
}

export async function purgeEvents(database: Database, { before }: Before): Promise<void> {
  await database.delete(events).where(lt(events.deliveredAt, before));
}

export async function purgeWorkflowTests(database: Database, { before }: Before): Promise<void> {
  await database
    .delete(workflowTests)
    .where(and(lt(workflowTests.createdAt, before), ne(workflowTests.status, 'running')));
}

export async function purgeWorkflows(database: Database, workspaceId: string): Promise<void> {
  const own = await database
    .select({ id: workflows.id })
    .from(workflows)
    .where(eq(workflows.workspaceId, workspaceId))
    .orderBy(asc(workflows.id));
  await deleteWorkflows(
    database,
    own.map(({ id }) => id),
  );
  await database.delete(workflowTests).where(eq(workflowTests.workspaceId, workspaceId));
  await database.delete(events).where(eq(events.workspaceId, workspaceId));
}
