import { sql } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import type { Database } from '../src/create-database.ts';

export async function countLockWaits(database: Database) {
  const { rows } = await database.execute(
    sql`select 1 from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`,
  );
  return rows.length;
}

export async function waitForLockWaits(database: Database, total: number) {
  await vi.waitFor(
    async () => {
      expect(await countLockWaits(database)).toBe(total);
    },
    { timeout: 10_000 },
  );
}
