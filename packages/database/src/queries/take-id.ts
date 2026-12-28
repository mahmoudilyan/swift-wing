import { sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';

export async function takeId(database: Pick<Database, 'execute'>) {
  const { rows } = await database.execute<{ id: string }>(sql`select uuidv7() as id`);
  const [row] = rows;
  if (row === undefined) {
    throw new Error('Postgres gave no ID');
  }
  return row.id;
}
