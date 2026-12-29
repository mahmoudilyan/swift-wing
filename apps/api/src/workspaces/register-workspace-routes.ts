import { describeSummary } from '@swift-wing/billing';
import { findAccountProblem, findWorkspaceSummary } from '@swift-wing/database';
import type { FastifyInstance } from 'fastify';
import type { ConnectedBilling } from '../billing/connect-billing.ts';
import { HttpError } from '../http-error.ts';
import { isAdmin } from '../require-workspace.ts';
import type { WorkspaceRouteOptions } from '../require-workspace.ts';
import { describeWorkspace } from './describe-workspace.ts';

type SummaryRouteOptions = WorkspaceRouteOptions & {
  billing: ConnectedBilling | null;
  now: () => Date;
};

export function registerWorkspaceRoutes(
  server: FastifyInstance,
  { billing, database, now, requireWorkspace }: SummaryRouteOptions,
) {
  server.get('/workspace', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const at = now();
    const role = { isAdmin: isAdmin(request) };
    const stored = await findWorkspaceSummary(database, { workspaceId, at });
    if (stored === undefined) {
      throw new HttpError(404, 'This workspace does not exist.');
    }
    const plan =
      billing === null
        ? { planName: null, nextMicros: stored.freeMicros, buyingBlock: 'not_set_up' as const }
        : await describeSummary(billing.context, { workspaceId, ...role });
    const accountProblem = await findAccountProblem(database, { workspaceId });
    reply.header('cache-control', 'no-store');
    return describeWorkspace(workspaceId, { ...stored, ...role, accountProblem }, plan, at);
  });
}
