import {
  listIntegrationActivity,
  listIntegrationSites,
  listIntegrationUses,
} from '@swift-wing/database';
import type { Integrations } from '@swift-wing/shared';
import { integrationDays } from '@swift-wing/shared';
import type { FastifyInstance } from 'fastify';
import type { AutomationOptions } from '../automations/automation-options.ts';
import { isAdmin } from '../require-workspace.ts';

const dayMs = 24 * 60 * 60_000;

export function registerIntegrationRoutes(server: FastifyInstance, options: AutomationOptions) {
  const { access, database, requireWorkspace, webhooks } = options;

  server.get('/integrations', async (request, reply): Promise<Integrations> => {
    const workspaceId = await requireWorkspace(request);
    const since = new Date(access.now().getTime() - integrationDays * dayMs);
    const { addressCount, uses } = await listIntegrationUses(database, { workspaceId });
    const activity = await listIntegrationActivity(database, { workspaceId, since });
    const sites = await listIntegrationSites(database, { workspaceId });
    reply.header('cache-control', 'no-store');
    return {
      isAdmin: isAdmin(request),
      sites,
      uses,
      activity,
      webhook: { setUp: webhooks.signingKey !== undefined, addressCount },
    };
  });
}
