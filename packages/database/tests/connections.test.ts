import { setTimeout } from 'node:timers/promises';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { sql } from 'drizzle-orm';
import { afterAll, expect, test, vi } from 'vitest';
import { createDatabase } from '../src/index.ts';

const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
const reportError = vi.fn();
const { database, close } = createDatabase(connectionString, reportError);
const administrator = createDatabase(connectionString, reportError);
afterAll(() => Promise.all([close(), administrator.close()]));

function dropOtherConnections() {
  return administrator.database.execute(
    sql`select pg_terminate_backend(pid) from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid()`,
  );
}

test('reconnects after Postgres drops an idle connection', async () => {
  await database.execute(sql`select 1`);
  await dropOtherConnections();
  await vi.waitFor(() => {
    expect(reportError).toHaveBeenCalled();
  });
  await setTimeout(100);
  expect(reportError).toHaveBeenCalledTimes(1);

  expect((await database.execute(sql`select 1 as answer`)).rows).toEqual([{ answer: 1 }]);
});

test('reconnects after Postgres drops a connection inside a transaction', async () => {
  await expect(
    database.transaction(async (transaction) => {
      await transaction.execute(sql`select 1`);
      await dropOtherConnections();
      await transaction.execute(sql`select 1`);
    }),
  ).rejects.toThrow();

  expect((await database.execute(sql`select 1 as answer`)).rows).toEqual([{ answer: 1 }]);
});
