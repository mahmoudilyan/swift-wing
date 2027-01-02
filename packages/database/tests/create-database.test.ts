import { sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

test('spends no time compiling queries, also on connections opened later', async () => {
  const answers = await Promise.all(
    Array.from({ length: 4 }, () => database.execute(sql`select current_setting('jit') as jit`)),
  );
  expect(answers.map(({ rows }) => rows[0])).toEqual(
    Array.from({ length: 4 }, () => ({ jit: 'off' })),
  );
});

test('shares no lookup tables between the processes of a query, also on connections opened later', async () => {
  const answers = await Promise.all(
    Array.from({ length: 4 }, () =>
      database.execute(sql`select current_setting('enable_parallel_hash') as shared`),
    ),
  );
  expect(answers.map(({ rows }) => rows[0])).toEqual(
    Array.from({ length: 4 }, () => ({ shared: 'off' })),
  );
});
