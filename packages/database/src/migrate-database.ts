import { join } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from './create-database.ts';

export async function migrateDatabase(connectionString: string) {
  const { database, close } = createDatabase(connectionString);
  try {
    await migrate(database, { migrationsFolder: join(import.meta.dirname, '../migrations') });
  } finally {
    await close();
  }
}
