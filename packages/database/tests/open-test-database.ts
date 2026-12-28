import { createEmptyDatabase } from '@swift-wing/database-testing';
import { afterAll } from 'vitest';
import { createDatabase } from '../src/create-database.ts';
import { migrateDatabase } from '../src/migrate-database.ts';

export async function openTestDatabase(settings = '') {
  const connectionString = await createEmptyDatabase(
    process.env['TEST_DATABASE_SERVER_URL'] ?? '',
    settings,
  );
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  afterAll(close);
  return database;
}
