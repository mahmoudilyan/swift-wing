import { expect, test } from 'vitest';
import { claimDataSource, readDataSource, reportDataSourceProblem } from '../src/index.ts';
import { dataSource } from '../src/schema/index.ts';
import { createFilledWorkspace } from './filled-workspace.ts';
import { openTestDatabase } from './open-test-database.ts';

const at = new Date('2026-12-15T12:00:00Z');
const later = new Date('2026-12-15T13:00:00Z');

test('says nothing before a worker has started', async () => {
  const database = await openTestDatabase();

  expect(await readDataSource(database)).toBeNull();
  expect(await reportDataSourceProblem(database, { problem: 'daily_cap', at })).toBe(false);
});

test('keeps the first kind of data for good, also while lookups are off', async () => {
  const database = await openTestDatabase();

  expect(await claimDataSource(database, { mode: 'off', at })).toBe('claimed');
  expect(await readDataSource(database)).toEqual({ mode: 'off', dataKind: null, problem: null });
  expect(await claimDataSource(database, { mode: 'sample', at })).toBe('claimed');
  expect(await claimDataSource(database, { mode: 'live', at: later })).toBe('holds_sample');
  expect(await database.select().from(dataSource)).toMatchObject([
    { id: 1, mode: 'sample', dataKind: 'sample', seenAt: at },
  ]);
  expect(await claimDataSource(database, { mode: 'off', at: later })).toBe('claimed');
  expect(await database.select().from(dataSource)).toMatchObject([
    { mode: 'off', dataKind: 'sample', seenAt: later },
  ]);
});

test('takes lookups made before the kind was known for live data', async () => {
  const database = await openTestDatabase();
  await createFilledWorkspace(database);

  expect(await claimDataSource(database, { mode: 'sample', at })).toBe('holds_live');
  expect(await readDataSource(database)).toMatchObject({ mode: 'off', dataKind: null });
  expect(await claimDataSource(database, { mode: 'live', at })).toBe('claimed');
});

test('two workers that start at once on a new database cannot both claim it', async () => {
  const database = await openTestDatabase();

  const claims = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      claimDataSource(database, { mode: index % 2 === 0 ? 'live' : 'sample', at }),
    ),
  );

  const winner = await readDataSource(database);
  expect(claims.filter((claim) => claim === 'claimed')).toHaveLength(10);
  expect(new Set(claims)).toEqual(
    new Set(['claimed', winner?.dataKind === 'live' ? 'holds_live' : 'holds_sample']),
  );
});

test('changes the reported problem only when it differs', async () => {
  const database = await openTestDatabase();
  await claimDataSource(database, { mode: 'live', at });

  expect(await reportDataSourceProblem(database, { problem: null, at })).toBe(false);
  expect(await reportDataSourceProblem(database, { problem: 'balance_empty', at })).toBe(true);
  expect(await reportDataSourceProblem(database, { problem: 'balance_empty', at: later })).toBe(
    false,
  );
  expect(await database.select().from(dataSource)).toMatchObject([
    { problem: 'balance_empty', problemAt: at },
  ]);
  expect(await reportDataSourceProblem(database, { problem: null, at: later })).toBe(true);
  expect(await readDataSource(database)).toMatchObject({ problem: null });
});
