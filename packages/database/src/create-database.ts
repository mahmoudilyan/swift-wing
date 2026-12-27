import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

export function createDatabase(
  connectionString: string,
  reportConnectionError: (error: Error) => void,
) {
  const pool = new Pool({ connectionString });
  pool.on('error', () => undefined);
  pool.on('connect', (client) => {
    client.on('error', reportConnectionError);
  });
  return { database: drizzle(pool, { casing: 'snake_case' }), close: () => pool.end() };
}

export type Database = ReturnType<typeof createDatabase>['database'];

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
