import { clerkPlugin, getAuth } from '@clerk/fastify';
import type { ClerkFastifyOptions } from '@clerk/fastify';
import fastify from 'fastify';
import type { FastifyServerOptions } from 'fastify';
import { answerError } from './answer-error.ts';
import { createRequireWorkspace } from './require-workspace.ts';
import type { WorkspaceOptions } from './require-workspace.ts';
import { registerSheetRoutes } from './sheets/register-sheet-routes.ts';
import { registerWorkspaceRoutes } from './workspaces/register-workspace-routes.ts';

type BuildServerOptions = WorkspaceOptions & {
  clerk: ClerkFastifyOptions;
  logger?: NonNullable<FastifyServerOptions['logger']>;
};

export function buildServer({ clerk, logger = false, ...workspaceOptions }: BuildServerOptions) {
  const { database } = workspaceOptions;
  const requireWorkspace = createRequireWorkspace(workspaceOptions);
  const server = fastify({ logger });
  server.setErrorHandler(answerError);
  server.get('/health', () => ({ status: 'ok' }));
  server.register(async (authenticated) => {
    await authenticated.register(clerkPlugin, { ...clerk, hookName: 'onRequest' });
    authenticated.addHook('onRequest', async (request, reply) => {
      if (!getAuth(request).isAuthenticated) {
        await reply.code(401).send({ error: 'Unauthenticated' });
      }
    });
    authenticated.get('/me', (request) => ({ userId: getAuth(request).userId }));
    registerWorkspaceRoutes(authenticated, { database, requireWorkspace });
    await registerSheetRoutes(authenticated, { database, requireWorkspace });
  });
  return server;
}
