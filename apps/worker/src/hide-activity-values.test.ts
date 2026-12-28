import { inspect } from 'node:util';
import { createDatabase, ensureWorkspace, migrateDatabase } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { ApplicationFailure } from '@temporalio/activity';
import { MockActivityEnvironment } from '@temporalio/testing';
import { afterAll, expect, test } from 'vitest';
import { hideActivityValues } from './hide-activity-values.ts';

const secret = 'judith@example.com';
const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
const offline = createDatabase('postgres://127.0.0.1:1/unused', console.error);

afterAll(async () => {
  await close();
  await offline.close();
});

function run(activity: () => Promise<unknown>) {
  return new MockActivityEnvironment(undefined, { interceptors: [hideActivityValues] })
    .run(activity)
    .catch((error: unknown) => error);
}

function saveSecret(target: Database) {
  return ensureWorkspace(target, { clerkOrganizationId: secret, monthlyAllowanceMicros: -1 });
}

test.each([
  ['a refused query', () => saveSecret(database), 'workspaces_allowance'],
  [
    'a query that caused another error',
    () =>
      saveSecret(database).catch((cause: unknown) => {
        throw new Error(`Not saved: ${secret}`, { cause });
      }),
    'workspaces_allowance',
  ],
  ['a lost connection', () => saveSecret(offline.database), 'ECONNREFUSED'],
])('%s reaches Temporal without its values', async (_name, activity, reason) => {
  const error = await run(activity);

  expect(error).toBeInstanceOf(ApplicationFailure);
  expect(error).toMatchObject({ type: 'DatabaseError', nonRetryable: false });
  expect(inspect(error)).toContain(reason);
  expect(inspect(error, { depth: null, showHidden: true })).not.toContain(secret);
});

test('leaves answers and other errors as they are', async () => {
  const error = ApplicationFailure.nonRetryable('Unknown provider');

  expect(await run(() => Promise.resolve('done'))).toBe('done');
  expect(await run(() => Promise.reject(error))).toBe(error);
});
