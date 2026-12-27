import { describeSummary } from '@swift-wing/billing';
import { findWorkspaceSummary } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { FastifyInstance } from 'fastify';
import type { ConnectedBilling } from '../billing/connect-billing.ts';
import { HttpError } from '../http-error.ts';
import { isAdmin } from '../require-workspace.ts';
import type { RequireWorkspace } from '../require-workspace.ts';
import { describeWorkspace } from './describe-workspace.ts';

type WorkspaceRouteOptions = {
  billing: ConnectedBilling | null;
  database: Database;
  now: () => Date;
  requireWorkspace: RequireWorkspace;
};

export function registerWorkspaceRoutes(
  server: FastifyInstance,
  { billing, database, now, requireWorkspace }: WorkspaceRouteOptions,
) {
  server.get('/workspace', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const at = now();
    const stored = await findWorkspaceSummary(database, { workspaceId, at });
    if (stored === undefined) {
      throw new HttpError(404, 'This workspace does not exist.');
    }
    const plan =
      billing === null
        ? { planName: null, nextMicros: stored.freeMicros, buyingBlock: 'not_set_up' as const }
        : await describeSummary(billing.context, { workspaceId, isAdmin: isAdmin(request) });
    reply.header('cache-control', 'no-store');
    return describeWorkspace(workspaceId, stored, plan, at);
  });
}
