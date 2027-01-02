import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { ClientBase } from 'pg';

async function prepareConnection(client: ClientBase) {
  await client.query('set jit = off');
  await client.query('set enable_parallel_hash = off');
}

export function createDatabase(
  connectionString: string,
  reportConnectionError: (error: Error) => void,
) {
  const settings = { connectionString, onConnect: prepareConnection };
  const pool = new Pool(settings);
  pool.on('error', () => undefined);
  pool.on('connect', (client) => {
    client.on('error', reportConnectionError);
  });
  return { database: drizzle(pool, { casing: 'snake_case' }), close: () => pool.end() };
}

export type Database = ReturnType<typeof createDatabase>['database'];

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
