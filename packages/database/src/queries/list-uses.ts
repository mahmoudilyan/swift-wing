import type { ListUses } from '@swift-wing/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  audiences,
  trackedSignals,
  workflows,
  workflowUses,
  workflowVersions,
} from '../schema/index.ts';
import { byName } from './by-name.ts';
import { isOwnSignal } from './signal-names.ts';

type ListReference = { workspaceId: string; sheetId: string };

export async function findListUses(
  database: Pick<Database, 'select'>,
  { workspaceId, sheetId }: ListReference,
): Promise<ListUses> {
  const [usingAudiences, usingWorkflows, usingSignals] = await Promise.all([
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
    database
      .select({
        name: trackedSignals.name,
        goesInto: sql`${trackedSignals.sheetId} = ${sheetId}`.mapWith(Boolean),
        leavesOut: sql`${sheetId}::uuid = any(${trackedSignals.leaveOutSheetIds})`.mapWith(Boolean),
      })
      .from(trackedSignals)
      .where(isOwnSignal(workspaceId))
      .orderBy(byName(trackedSignals.name), trackedSignals.id),
  ]);
  return {
    audiences: usingAudiences.map(({ name }) => name),
    workflows: usingWorkflows.map(({ name }) => name),
    signals: usingSignals.flatMap(({ goesInto, name }) => (goesInto ? [name] : [])),
    signalsLeavingOut: usingSignals.flatMap(({ goesInto, leavesOut, name }) =>
      leavesOut && !goesInto ? [name] : [],
    ),
  };
}
