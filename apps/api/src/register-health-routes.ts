import { describeFailure, pingDatabase } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { createReadiness, healthPath, readyPath } from '@swift-wing/shared';
import type { Log } from '@swift-wing/workflows/client';
import type { FastifyInstance } from 'fastify';

type HealthOptions = {
  database: Database;
  log: Log;
  pingTemporal: () => Promise<void>;
};

const quiet = { logLevel: 'warn' } as const;

export function registerHealthRoutes(
  server: FastifyInstance,
  { database, log, pingTemporal }: HealthOptions,
) {
  const isReady = createReadiness({
    checks: { postgres: () => pingDatabase(database), temporal: pingTemporal },
    report: (check, error) => {
      log('error', 'The API is not ready', { check, reason: describeFailure(error) });
    },
  });
  server.get(healthPath, quiet, () => ({ status: 'ok' }));
  server.get(readyPath, quiet, async (_request, reply) => {
    if (await isReady()) {
      return { status: 'ok' };
    }
    return reply.code(503).send({ status: 'unavailable' });
  });
}
