import { DatabaseError } from 'pg';
import { expect, test } from 'vitest';
import { createDatabase, describeFailure, findWorkspaceState } from '../src/index.ts';

async function failWith(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    return describeFailure(error);
  }
  throw new Error('Nothing failed');
}

test('never tells the values of a query', async () => {
  const { database, close } = createDatabase('postgres://127.0.0.1:1/unused', () => undefined);
  const failure = await failWith(() => findWorkspaceState(database, 'org_private'));
  await close();

  expect(failure).toContain('ECONNREFUSED');
  expect(failure).not.toContain('org_private');
});

test('names what Postgres refused', () => {
  const error = new DatabaseError('duplicate key', 1, 'error');
  Object.assign(error, { code: '23505', detail: 'Key (id)=(org_private)', table: 'workspaces' });

  expect(describeFailure(error)).toBe('Postgres refused a query (23505, workspaces)');
});

test('never tells the address a mail server refused', () => {
  const error = new Error('Recipient failed: 550 5.1.1 <ada@example.com> no such user');

  expect(describeFailure(error)).toBe('Recipient failed: 550 5.1.1 (address) no such user');
});

test('tells the cause, and keeps a message that names it', () => {
  const cause = new Error('the price is archived');

  expect(describeFailure(new Error('Could not signal', { cause }))).toBe('the price is archived');
  expect(describeFailure(new Error('starter: the price is archived', { cause }))).toBe(
    'starter: the price is archived',
  );
});
