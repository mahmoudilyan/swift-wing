import { expect, onTestFinished, test } from 'vitest';
import { createDatabase, pingDatabase } from '../src/index.ts';
import { openTestDatabase } from './open-test-database.ts';

test('answers while Postgres is there', async () => {
  await expect(pingDatabase(await openTestDatabase())).resolves.toBeUndefined();
});

test('fails when Postgres is away', async () => {
  const { database, close } = createDatabase('postgres://127.0.0.1:1/unused', console.error);
  onTestFinished(close);

  await expect(pingDatabase(database)).rejects.toThrow();
});
