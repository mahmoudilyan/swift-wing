import { listSteps } from '@swift-wing/shared';
import type { WorkflowDefinition } from '@swift-wing/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { workflows, workflowVersions } from '../schema/index.ts';
import type { events } from '../schema/index.ts';
import { removeAudienceMember } from './audience-additions.ts';

type Leaving = Pick<typeof events.$inferSelect, 'workspaceId' | 'sheetId' | 'rowIds'>;

function findAudiences(definition: WorkflowDefinition) {
  const audienceIds = listSteps(definition).flatMap(({ step }) =>
    step.type === 'add_to_audience' && step.removeWhenLeft && step.audienceId !== null
      ? [step.audienceId]
      : [],
  );
  return [...new Set(audienceIds)].sort();
}

export async function removeLeavers(
  transaction: Transaction,
  { workspaceId, sheetId, rowIds }: Leaving,
) {
  if (sheetId === null) {
    return;
  }
  const listeners = await transaction
    .select({ workflowId: workflows.id, definition: workflowVersions.definition })
    .from(workflows)
    .innerJoin(
      workflowVersions,
      and(
        eq(workflowVersions.workflowId, workflows.id),
        eq(workflowVersions.number, workflows.currentVersion),
      ),
    )
    .where(
      and(
        eq(workflows.workspaceId, workspaceId),
        eq(workflows.startSheetId, sheetId),
        isNull(workflows.deletedAt),
      ),
    )
    .orderBy(asc(workflows.id));
  for (const { workflowId, definition } of listeners) {
    for (const audienceId of findAudiences(definition)) {
      for (const rowId of rowIds) {
        await removeAudienceMember(transaction, { workspaceId, audienceId, rowId, workflowId });
      }
    }
  }
}
