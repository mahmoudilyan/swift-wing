import { endPlanNow } from '@swift-wing/billing';
import type { Directory, SyncContext } from '@swift-wing/billing';
import {
  listPurgeableWorkspaces,
  purgeWorkspaceRecord,
  purgeWorkspaceSheets,
  startWorkspacePurge,
} from '@swift-wing/database';
import type { PurgeableWorkspace } from '@swift-wing/database';
import type { AreaContext } from '../areas/area-activities.ts';
import type { WorkspaceCleaner } from '../areas/workspace-cleaners.ts';
import { describeFailure } from '../client/log.ts';

const daysToRestore = 30;

export type PurgeTools = {
  billing: SyncContext | null;
  cleaners: readonly WorkspaceCleaner[];
  directory: Directory | null;
};

async function endLivePlan({ billing }: PurgeTools, customer: string | null) {
  if (customer === null) {
    return;
  }
  if (billing === null) {
    throw new Error('The worker needs the Stripe settings to end the plan of this workspace');
  }
  await endPlanNow(billing, customer);
}

async function deleteOrganization({ directory }: PurgeTools, organizationId: string | null) {
  if (organizationId === null) {
    return;
  }
  if (directory === null) {
    throw new Error('The worker needs CLERK_SECRET_KEY to remove the organization');
  }
  await directory.deleteOrganization(organizationId);
}

async function purgeWorkspace(
  context: AreaContext,
  tools: PurgeTools,
  { clerkOrganizationId, stripeCustomerId, workspaceId }: PurgeableWorkspace,
) {
  const { database } = context;
  await endLivePlan(tools, stripeCustomerId);
  for (const clean of tools.cleaners) {
    await clean(context, workspaceId);
  }
  await purgeWorkspaceSheets(database, workspaceId);
  await deleteOrganization(tools, clerkOrganizationId);
  await purgeWorkspaceRecord(database, { workspaceId, stripeCustomerId });
}

export async function purgeDeletedWorkspaces(
  context: AreaContext,
  tools: PurgeTools,
): Promise<void> {
  const { database, log, now } = context;
  const at = now();
  const deletedBefore = new Date(at);
  deletedBefore.setUTCDate(deletedBefore.getUTCDate() - daysToRestore);
  let failedCount = 0;
  for (const workspace of await listPurgeableWorkspaces(database, { deletedBefore })) {
    const { workspaceId } = workspace;
    try {
      if (await startWorkspacePurge(database, { workspaceId, deletedBefore, at })) {
        await purgeWorkspace(context, tools, workspace);
        log('info', 'A deleted workspace was removed', { workspaceId });
      }
    } catch (error) {
      failedCount += 1;
      log('error', 'A deleted workspace was not removed yet', {
        workspaceId,
        reason: describeFailure(error),
      });
    }
  }
  if (failedCount > 0) {
    throw new Error(`Deleted workspaces that were not removed: ${failedCount}`);
  }
}
