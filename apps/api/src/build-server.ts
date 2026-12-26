import { clerkPlugin, getAuth } from '@clerk/fastify';
import type { ClerkFastifyOptions } from '@clerk/fastify';
import type { Database } from '@swift-wing/database';
import fastify from 'fastify';
import type { FastifyServerOptions } from 'fastify';
import { answerError } from './answer-error.ts';
import { registerSheetRoutes } from './sheets/register-sheet-routes.ts';

type BuildServerOptions = {
  clerk: ClerkFastifyOptions;
  database: Database;
  logger?: NonNullable<FastifyServerOptions['logger']>;
  monthlyAllowanceMicros: number | null;
};

export function buildServer({
  clerk,
  database,
  logger = false,
  monthlyAllowanceMicros,
}: BuildServerOptions) {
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
    await registerSheetRoutes(authenticated, { database, monthlyAllowanceMicros });
  });
  return server;
}
