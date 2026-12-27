import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { afterAll, expect, test } from 'vitest';
import { z } from 'zod';
import { migrateDatabase } from '../src/index.ts';

const releasedCount = 3;
const migrationsFolder = join(import.meta.dirname, '../migrations');
const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ tag: z.string(), when: z.number() })),
});
const journal = journalSchema.parse(
  JSON.parse(await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8')),
);

const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
const client = new Client({ connectionString });
await client.connect();
afterAll(() => client.end());

async function migrateToRelease() {
  const folder = await mkdtemp(join(tmpdir(), 'released-migrations-'));
  try {
    await cp(migrationsFolder, folder, { recursive: true });
    const entries = journal.entries.slice(0, releasedCount);
    await writeFile(join(folder, 'meta/_journal.json'), JSON.stringify({ ...journal, entries }));
    await migrate(drizzle({ client }), { migrationsFolder: folder });
  } finally {
    await rm(folder, { recursive: true });
  }
}

test('gives every migration a later time than the one before, or servers would skip it', () => {
  const times = journal.entries.map(({ when }) => when);
  expect(new Set(times).size).toBe(times.length);
  expect(times).toEqual(times.toSorted((one, other) => one - other));
});

test('keeps the data of a server that has lists, imports, runs and usage', async () => {
  await migrateToRelease();
  await client.query(`
    with workspace as (
      insert into workspaces (name, monthly_allowance_micros) values ('Mine', 7000000) returning id
    ), usage as (
      insert into workspace_usage (workspace_id, month, spent_micros)
      select id, '2026-12-01', 4000000 from workspace
    ), sheet as (
      insert into sheets (workspace_id, name) select id, 'Leads' from workspace returning id
    ), leads as (
      insert into sheet_rows (sheet_id, position) select id, 1 from sheet union all select id, 2 from sheet
    ), created as (
      insert into imports (sheet_id, file_name, imported_count, rejected_count)
      select id, 'leads.csv', 2, 1 from sheet returning id
    )
    insert into import_rejections (import_id, line_number, reason) select id, 4, 'No name' from created
  `);
  await client.query(`
    with version as (
      insert into waterfall_versions (sheet_id, output)
      select id, 'work_email' from sheets returning id, sheet_id
    ), run as (
      insert into runs (sheet_id, version_id, column_name, kind, status, spent_micros)
      select sheet_id, id, 'Work email', 'test', 'finished', 4000000 from version returning id, sheet_id
    ), cell as (
      insert into run_cells (sheet_id, run_id, row_id, ordinal, status)
      select run.sheet_id, run.id, sheet_rows.id, 1, 'found' from run
      join sheet_rows on sheet_rows.sheet_id = run.sheet_id and position = 1
    )
    insert into lookups (run_id, endpoint_id, input_hash, pass, status, owner_row_id, usage_month,
      token_fingerprint, reserved_micros, cost_micros, cost_source, value)
    select run.id, 'finder', 'hash', 1, 'found', sheet_rows.id, '2026-12-01', 'token', 0, 4000000,
      'treg', 'ada@example.com' from run
    join sheet_rows on sheet_rows.sheet_id = run.sheet_id and position = 1
  `);

  await migrateDatabase(connectionString);
  await migrateDatabase(connectionString);

  const { rows: applied } = await client.query(
    'select count(*)::integer as total from drizzle.__drizzle_migrations',
  );
  expect(applied).toEqual([{ total: journal.entries.length }]);
  const { rows: imports } = await client.query(
    `select request_id is not null as "hasRequest", columns, summary, reason, "values"
      from imports join import_rejections on import_rejections.import_id = imports.id`,
  );
  expect(imports).toEqual([
    { hasRequest: true, columns: [], summary: '', reason: 'No name', values: null },
  ]);
  const { rows: months } = await client.query(
    `select month::text, monthly_micros::integer as monthly, search_spent_micros::integer as searches from credit_months`,
  );
  expect(months).toEqual([{ month: '2026-12-01', monthly: 7_000_000, searches: 0 }]);
  const { rows: totals } = await client.query(
    `select (select count(distinct lead_id)::integer from sheet_rows) as leads,
      (select count(*)::integer from lead_changes join sheets on sheets.id = sheet_id
        where row_id is null) as "listsToIndex"`,
  );
  expect(totals).toEqual([{ leads: 2, listsToIndex: 1 }]);
  const { rows: runs } = await client.query(
    `select runs.status, run_cells.status as cell, lookups.value, unanswered_sends as unanswered
      from runs join run_cells on run_cells.run_id = runs.id join lookups on lookups.run_id = runs.id`,
  );
  expect(runs).toEqual([
    { status: 'finished', cell: 'found', value: 'ada@example.com', unanswered: 0 },
  ]);
});
