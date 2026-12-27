import { clerkPlugin, getAuth } from '@clerk/fastify';
import type { ClerkFastifyOptions } from '@clerk/fastify';
import fastify from 'fastify';
import type { FastifyServerOptions } from 'fastify';

type BuildServerOptions = {
  clerk: ClerkFastifyOptions;
  logger?: NonNullable<FastifyServerOptions['logger']>;
};

export function buildServer({ clerk, logger = false }: BuildServerOptions) {
  const server = fastify({ logger });
  server.get('/health', () => ({ status: 'ok' }));
  server.register(async (authenticated) => {
    await authenticated.register(clerkPlugin, clerk);
    authenticated.addHook('preHandler', async (request, reply) => {
      if (!getAuth(request).isAuthenticated) {
        await reply.code(401).send({ error: 'Unauthenticated' });
      }
    });
    authenticated.get('/me', (request) => ({ userId: getAuth(request).userId }));
  });
  return server;
}
