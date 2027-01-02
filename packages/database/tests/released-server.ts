import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { onTestFinished } from 'vitest';
import { z } from 'zod';

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ tag: z.string(), when: z.number() })),
});

export const migrationsFolder = join(import.meta.dirname, '../migrations');
export const journal = journalSchema.parse(
  JSON.parse(await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8')),
);

async function migrateToRelease(client: Client, count: number) {
  const folder = await mkdtemp(join(tmpdir(), 'released-migrations-'));
  try {
    await cp(migrationsFolder, folder, { recursive: true });
    const entries = journal.entries.slice(0, count);
    await writeFile(join(folder, 'meta/_journal.json'), JSON.stringify({ ...journal, entries }));
    await migrate(drizzle({ client }), { migrationsFolder: folder });
  } finally {
    await rm(folder, { recursive: true });
  }
}

export async function createReleasedServer(count: number) {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  const client = new Client({ connectionString });
  await client.connect();
  onTestFinished(() => client.end());
  await migrateToRelease(client, count);
  return { client, connectionString };
}
