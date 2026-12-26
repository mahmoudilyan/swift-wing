import fastify from 'fastify';
import type { FastifyServerOptions } from 'fastify';

export function buildServer(options: FastifyServerOptions = {}) {
  const server = fastify(options);
  server.get('/health', () => ({ status: 'ok' }));
  return server;
}
