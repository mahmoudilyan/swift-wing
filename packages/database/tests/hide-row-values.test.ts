import { inspect } from 'node:util';
import { expect, test } from 'vitest';
import { hideRowValues } from '../src/index.ts';
import { importRejections, workspaces } from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const secret = 'judith@example.com';

test('describes a failed query without the values it was given', async () => {
  const workspace = { clerkOrganizationId: secret, name: 'Workspace' };
  await database.insert(workspaces).values(workspace);
  const error: unknown = await database
    .insert(workspaces)
    .values(workspace)
    .catch((reason: unknown) => reason);

  expect(inspect(error)).toContain(secret);
  expect(hideRowValues(error)).toMatchObject({ code: '23505', table: 'workspaces' });
  expect(inspect(hideRowValues(error), { depth: null, showHidden: true })).not.toContain(secret);
});

test('leaves out a value that Postgres repeats in its message', async () => {
  const error: unknown = await database
    .insert(importRejections)
    .values({ importId: secret, lineNumber: 1, summary: secret, reason: secret })
    .catch((reason: unknown) => reason);

  expect(inspect(hideRowValues(error), { depth: null, showHidden: true })).not.toContain(secret);
});

test('keeps other errors as they are', () => {
  const error = new Error('Something else');

  expect(hideRowValues(error)).toBe(error);
});
