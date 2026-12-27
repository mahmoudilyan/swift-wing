import type { ListUses } from '@swift-wing/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { audiences, workflows, workflowUses, workflowVersions } from '../schema/index.ts';
import { byName } from './by-name.ts';

type ListReference = { workspaceId: string; sheetId: string };

export async function findListUses(
  database: Pick<Database, 'select'>,
  { workspaceId, sheetId }: ListReference,
): Promise<ListUses> {
  const [usingAudiences, usingWorkflows] = await Promise.all([
    database
      .select({ name: audiences.name })
      .from(audiences)
      .where(
        and(
          eq(audiences.workspaceId, workspaceId),
          eq(audiences.sheetId, sheetId),
          isNull(audiences.deletedAt),
        ),
      )
      .orderBy(byName(audiences.name), audiences.id),
    database
      .select({ name: workflows.name })
      .from(workflows)
      .innerJoin(
        workflowVersions,
        and(
          eq(workflowVersions.workflowId, workflows.id),
          eq(workflowVersions.number, workflows.currentVersion),
        ),
      )
      .innerJoin(
        workflowUses,
        and(
          eq(workflowUses.versionId, workflowVersions.id),
          eq(workflowUses.resource, 'list'),
          eq(workflowUses.resourceId, sheetId),
        ),
      )
      .where(and(eq(workflows.workspaceId, workspaceId), isNull(workflows.deletedAt)))
      .orderBy(byName(workflows.name), workflows.id),
  ]);
  return {
    audiences: usingAudiences.map(({ name }) => name),
    workflows: usingWorkflows.map(({ name }) => name),
  };
}
