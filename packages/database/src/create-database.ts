import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

export function createDatabase(connectionString: string) {
  const pool = new Pool({ connectionString });
  return { database: drizzle(pool, { casing: 'snake_case' }), close: () => pool.end() };
}

export type Database = ReturnType<typeof createDatabase>['database'];
