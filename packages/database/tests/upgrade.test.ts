import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { Client } from 'pg';
import { afterAll, expect, test } from 'vitest';

const migrations = join(import.meta.dirname, '../migrations');
const client = new Client({
  connectionString: await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? ''),
});
await client.connect();
afterAll(() => client.end());

async function migrate(names: readonly string[]) {
  for (const name of names) {
    await client.query(await readFile(join(migrations, `${name}.sql`), 'utf8'));
  }
}

test('keeps the data of a server that has lists, imports and usage', async () => {
  await migrate(['0000_create-sheets', '0001_enrichment', '0002_lookup-cost']);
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

  await migrate(['0003_product-areas', '0004_track-lead-changes']);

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
});
