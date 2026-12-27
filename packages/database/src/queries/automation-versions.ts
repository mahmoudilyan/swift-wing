import type { WorkflowDefinition } from '@swift-wing/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { workflows, workflowVersions } from '../schema/index.ts';

export type WorkflowReference = { workspaceId: string; workflowId: string };

export type LockedWorkflow = typeof workflows.$inferSelect & {
  versionId: string;
  definition: WorkflowDefinition;
};

export async function readVersion(
  database: Pick<Database, 'select'>,
  { workflowId, number }: { workflowId: string; number: number },
) {
  const [version] = await database
    .select({ versionId: workflowVersions.id, definition: workflowVersions.definition })
    .from(workflowVersions)
    .where(and(eq(workflowVersions.workflowId, workflowId), eq(workflowVersions.number, number)));
  if (version === undefined) {
    throw new Error('The workflow has no such version');
  }
  return version;
}

export async function lockWorkflow(
  transaction: Transaction,
  { workspaceId, workflowId }: WorkflowReference,
  strength: 'no key update' | 'share' = 'no key update',
): Promise<LockedWorkflow | undefined> {
  const [workflow] = await transaction
    .select()
    .from(workflows)
    .where(
      and(
        eq(workflows.id, workflowId),
        eq(workflows.workspaceId, workspaceId),
        isNull(workflows.deletedAt),
      ),
    )
    .for(strength);
  return workflow === undefined
    ? undefined
    : {
        ...workflow,
        ...(await readVersion(transaction, { workflowId, number: workflow.currentVersion })),
      };
}
