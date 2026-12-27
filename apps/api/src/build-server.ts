import { clerkPlugin, getAuth } from '@clerk/fastify';
import type { ClerkFastifyOptions } from '@clerk/fastify';
import multipart from '@fastify/multipart';
import { maximumFileSize } from '@swift-wing/shared';
import type { TemporalSettings } from '@swift-wing/workflows/client';
import fastify from 'fastify';
import type { FastifyServerOptions } from 'fastify';
import { answerError } from './answer-error.ts';
import { connectToTemporal } from './connect-to-temporal.ts';
import { registerColumnRoutes } from './columns/register-column-routes.ts';
import { registerDataSourceRoutes } from './data-source/register-data-source-routes.ts';
import { registerImportRoutes } from './imports/register-import-routes.ts';
import { registerLeadRoutes } from './leads/register-lead-routes.ts';
import { registerListRoutes } from './lists/register-list-routes.ts';
import { registerSearchRoutes } from './people/register-search-routes.ts';
import { createRequireWorkspace } from './require-workspace.ts';
import type { WorkspaceOptions } from './require-workspace.ts';
import { registerRunRoutes } from './runs/register-run-routes.ts';
import { registerSheetRoutes } from './sheets/register-sheet-routes.ts';
import { registerWorkspaceRoutes } from './workspaces/register-workspace-routes.ts';

type BuildServerOptions = WorkspaceOptions & {
  clerk: ClerkFastifyOptions;
  logger?: NonNullable<FastifyServerOptions['logger']>;
  temporal: TemporalSettings;
};

export function buildServer({
  clerk,
  logger = false,
  temporal,
  ...workspaceOptions
}: BuildServerOptions) {
  const { database } = workspaceOptions;
  const requireWorkspace = createRequireWorkspace(workspaceOptions);
  const server = fastify({ logger });
  const { close, ...backgroundWork } = connectToTemporal(temporal, {
    database,
    log: (level, message, details) => {
      server.log[level](details, message);
    },
  });
  server.addHook('onClose', close);
  const areaOptions = { database, requireWorkspace, ...backgroundWork };
  server.setErrorHandler(answerError);
  server.get('/health', () => ({ status: 'ok' }));
  server.register(async (authenticated) => {
    await authenticated.register(clerkPlugin, { ...clerk, hookName: 'onRequest' });
    await authenticated.register(multipart, {
      attachFieldsToBody: true,
      limits: { fields: 4, files: 1, fileSize: maximumFileSize },
    });
    authenticated.addHook('onRequest', async (request, reply) => {
      if (!getAuth(request).isAuthenticated) {
        await reply.code(401).send({ error: 'Unauthenticated' });
      }
    });
    authenticated.get('/me', (request) => ({ userId: getAuth(request).userId }));
    registerDataSourceRoutes(authenticated, areaOptions);
    registerWorkspaceRoutes(authenticated, areaOptions);
    registerLeadRoutes(authenticated, areaOptions);
    registerColumnRoutes(authenticated, areaOptions);
    registerRunRoutes(authenticated, areaOptions);
    registerSheetRoutes(authenticated, areaOptions);
    registerListRoutes(authenticated, areaOptions);
    registerImportRoutes(authenticated, areaOptions);
    registerSearchRoutes(authenticated, areaOptions);
  });
  return server;
}
