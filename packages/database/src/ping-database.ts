import { sql } from 'drizzle-orm';
import type { Database } from './create-database.ts';

export async function pingDatabase(database: Database): Promise<void> {
  await database.execute(sql`select 1`);
}
