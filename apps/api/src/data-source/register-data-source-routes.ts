import { readDataSource } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { DataSourceStatus } from '@swift-wing/shared';
import type { FastifyInstance } from 'fastify';

export function registerDataSourceRoutes(
  server: FastifyInstance,
  { database }: { database: Database },
) {
  server.get('/data-source', async (_request, reply): Promise<DataSourceStatus> => {
    const dataSource = await readDataSource(database);
    reply.header('cache-control', 'no-store');
    return { mode: dataSource?.mode ?? 'off', isSample: dataSource?.dataKind === 'sample' };
  });
}
