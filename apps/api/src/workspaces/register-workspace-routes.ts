import { findWorkspaceSummary } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http-error.ts';
import type { RequireWorkspace } from '../require-workspace.ts';
import { describeWorkspace } from './describe-workspace.ts';

type WorkspaceRouteOptions = { database: Database; requireWorkspace: RequireWorkspace };

export function registerWorkspaceRoutes(
  server: FastifyInstance,
  { database, requireWorkspace }: WorkspaceRouteOptions,
) {
  server.get('/workspace', async (request, reply) => {
    const workspaceId = await requireWorkspace(request);
    const at = new Date();
    const stored = await findWorkspaceSummary(database, { workspaceId, at });
    if (stored === undefined) {
      throw new HttpError(404, 'This workspace does not exist.');
    }
    reply.header('cache-control', 'no-store');
    return describeWorkspace(
      workspaceId,
      stored,
      { planName: null, nextMicros: stored.monthlyMicros, buyingBlock: 'not_set_up' },
      at,
    );
  });
}
