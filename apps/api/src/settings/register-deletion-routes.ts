import {
  describeFailure,
  describeUsage,
  endPlanWithWorkspace,
  readSituation,
  restorePlanWithWorkspace,
} from '@swift-wing/billing';
import {
  countWorkspaceContents,
  deleteWorkspace,
  findDeletion,
  findWorkspaceName,
  findWorkspaceState,
  restoreWorkspace,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { deleteWorkspaceSchema, isSameName, lastDayOf } from '@swift-wing/shared';
import type { Deletion, DeletionPreview } from '@swift-wing/shared';
import { signalRun } from '@swift-wing/workflows/client';
import type { SignalWithStart } from '@swift-wing/workflows/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ConnectedBilling } from '../billing/connect-billing.ts';
import { HttpError } from '../http-error.ts';
import { isAdmin, requireAdmin, requireOrganization } from '../require-workspace.ts';
import type { RequireWorkspace } from '../require-workspace.ts';

type DeletionRouteOptions = {
  billing: ConnectedBilling | null;
  database: Database;
  now: () => Date;
  requireWorkspace: RequireWorkspace;
  signalWithStart: SignalWithStart;
};

const daysToRestore = 30;
const noPlans = { plans: [], creditPriceWithoutPlanId: null };

function findLastDay(deletedAt: Date) {
  const day = new Date(deletedAt);
  day.setUTCDate(day.getUTCDate() + daysToRestore);
  return day.toISOString().slice(0, 10);
}

export function registerDeletionRoutes(
  server: FastifyInstance,
  { billing, database, now, requireWorkspace, signalWithStart }: DeletionRouteOptions,
) {
  async function findStoredDeletion(request: FastifyRequest) {
    const workspace = await findWorkspaceState(database, requireOrganization(request));
    return workspace === undefined ? undefined : findDeletion(database, workspace.id);
  }

  async function endPlan(workspaceId: string) {
    if (billing === null) {
      return;
    }
    try {
      await endPlanWithWorkspace(billing.context, workspaceId);
    } catch (error) {
      server.log.error({ reason: describeFailure(error) }, 'Stripe did not end a plan');
      throw new HttpError(502, 'We could not end your plan, so nothing was deleted. Try again.', {
        code: 'billing_unreachable',
      });
    }
  }

  async function restorePlan(workspaceId: string) {
    if (billing === null) {
      return;
    }
    try {
      await restorePlanWithWorkspace(billing.context, workspaceId);
    } catch (error) {
      server.log.error(
        { reason: describeFailure(error), workspaceId },
        'A workspace was restored, but its plan still ends',
      );
    }
  }

  server.get('/workspace/deletion-preview', async (request): Promise<DeletionPreview> => {
    requireAdmin(request);
    const workspaceId = await requireWorkspace(request);
    const plans = billing?.context.plans ?? noPlans;
    const [name, contents, { credits, current, month }] = await Promise.all([
      findWorkspaceName(database, workspaceId),
      countWorkspaceContents(database, workspaceId),
      readSituation({ database, now, plans }, workspaceId),
    ]);
    return {
      name,
      ...contents,
      restorableUntil: findLastDay(now()),
      planName: current?.name ?? null,
      planEndsOn: current === undefined ? null : lastDayOf(month),
      boughtLeft: describeUsage(credits).boughtLeft,
    };
  });

  server.post('/workspace/delete', async (request, reply) => {
    requireAdmin(request);
    const workspaceId = await requireWorkspace(request);
    const { name } = deleteWorkspaceSchema.parse(request.body);
    if (!isSameName(name, await findWorkspaceName(database, workspaceId))) {
      throw new HttpError(400, 'The name does not match.', { code: 'name_mismatch' });
    }
    await endPlan(workspaceId);
    const { endingRunIds } = await deleteWorkspace(database, { workspaceId, at: now() });
    await Promise.all(
      endingRunIds.map((runId) => signalRun(signalWithStart, { workspaceId, runId })),
    );
    return reply.code(204).send();
  });

  server.get('/workspace/deletion', async (request, reply): Promise<Deletion> => {
    const deletion = await findStoredDeletion(request);
    if (deletion === undefined) {
      throw new HttpError(404, 'This workspace is not deleted.');
    }
    reply.header('cache-control', 'no-store');
    return {
      name: deletion.name,
      deletedAt: deletion.deletedAt.toISOString(),
      purgesOn: findLastDay(deletion.deletedAt),
      isAdmin: isAdmin(request),
    };
  });

  server.post('/workspace/restore', async (request, reply) => {
    requireAdmin(request);
    const workspace = await findWorkspaceState(database, requireOrganization(request));
    const result =
      workspace === undefined ? 'gone' : await restoreWorkspace(database, workspace.id);
    if (workspace === undefined || result === 'gone') {
      throw new HttpError(410, 'This workspace is gone for good.', { code: 'workspace_gone' });
    }
    if (result === 'restored') {
      await restorePlan(workspace.id);
    }
    return reply.code(204).send();
  });
}
