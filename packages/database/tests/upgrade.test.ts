import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { expect, onTestFinished, test } from 'vitest';
import { z } from 'zod';
import { createDatabase, indexLeadChanges, migrateDatabase } from '../src/index.ts';

const releasedCount = 3;
const nameOldColumns = '0009_name-old-columns';
const migrationsFolder = join(import.meta.dirname, '../migrations');
const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ tag: z.string(), when: z.number() })),
});
const journal = journalSchema.parse(
  JSON.parse(await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8')),
);

const beforeSignals = 10;
const beforeCompanySources = 17;
const beforeSignalCredits = 18;
const beforeCreditSize = 19;

async function createReleasedServer(count = releasedCount) {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  const client = new Client({ connectionString });
  await client.connect();
  onTestFinished(() => client.end());
  await migrateToRelease(client, count);
  return { client, connectionString };
}

async function migrateToRelease(client: Client, count: number) {
  const folder = await mkdtemp(join(tmpdir(), 'released-migrations-'));
  try {
    await cp(migrationsFolder, folder, { recursive: true });
    const entries = journal.entries.slice(0, count);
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
  const { client, connectionString } = await createReleasedServer();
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

test('recognises the people of lists imported before columns had a meaning', async () => {
  const { client, connectionString } = await createReleasedServer();
  await client.query(`
    with workspace as (
      insert into workspaces (name) values ('Mine') returning id
    ), sheet as (
      insert into sheets (workspace_id, name) select id, 'Leads' from workspace returning id
    ), columns as (
      insert into sheet_columns (sheet_id, key, name, kind, position)
      select sheet.id, key, name, 'text', key from sheet, (values
        (1, 'Email Address'), (2, 'full_name'), (3, 'Company'), (4, 'E-mail'), (5, 'Notes')
      ) as header (key, name)
    ), created as (
      insert into imports (sheet_id, file_name, imported_count, rejected_count)
      select id, 'leads.csv', 1, 0 from sheet
    )
    insert into sheet_rows (sheet_id, position, "values")
    select id, 1, '{"1":"ada@example.com","2":"Ada Lane","3":"Northwind","4":"old@example.com","5":"Met in May"}'
    from sheet
  `);

  await migrateDatabase(connectionString);

  const { rows: columns } = await client.query(
    'select name, field from sheet_columns order by position',
  );
  expect(columns).toEqual([
    { name: 'Email Address', field: 'work_email' },
    { name: 'full_name', field: 'name' },
    { name: 'Company', field: 'company' },
    { name: 'E-mail', field: null },
    { name: 'Notes', field: null },
  ]);
  const { database, close } = createDatabase(connectionString, () => undefined);
  onTestFinished(() => close());
  await indexLeadChanges(database);
  const { rows: leads } = await client.query('select name, company, work_email from leads');
  expect(leads).toEqual([
    { name: 'Ada Lane', company: 'Northwind', work_email: 'ada@example.com' },
  ]);
});

test('leaves the columns alone whose meaning a person chose', async () => {
  const { client, connectionString } = await createReleasedServer();
  await migrateDatabase(connectionString);
  await client.query(`
    with workspace as (
      insert into workspaces (name) values ('Mine') returning id
    ), sheet as (
      insert into sheets (workspace_id, name) select id, 'Leads' from workspace returning id
    ), created as (
      insert into imports (sheet_id, file_name, imported_count, rejected_count, columns, request_id)
      select id, 'leads.csv', 1, 0, '["Email"]', gen_random_uuid() from sheet
    )
    insert into sheet_columns (sheet_id, key, name, kind, position)
    select id, 1, 'Email', 'text', 1 from sheet
  `);
  await client.query(await readFile(join(migrationsFolder, `${nameOldColumns}.sql`), 'utf8'));

  const { rows } = await client.query('select field from sheet_columns');
  expect(rows).toEqual([{ field: null }]);
});

test('keeps builds, workflows and events, and learns to know the companies in old lists', async () => {
  const { client, connectionString } = await createReleasedServer(beforeSignals);
  await client.query(`
    with workspace as (
      insert into workspaces (name) values ('Mine') returning id
    ), sheet as (
      insert into sheets (workspace_id, name, source) select id, 'Leads', 'people_search' from workspace
      returning id, workspace_id
    ), columns as (
      insert into sheet_columns (sheet_id, key, name, kind, position, field)
      select sheet.id, key, name, 'text', key, name::lead_field from sheet,
        (values (1, 'name'), (2, 'company'), (3, 'company_domain')) as header (key, name)
    ), added as (
      insert into sheet_rows (sheet_id, position, "values") select sheet.id, position, given::jsonb
      from sheet, (values
        (1, '{"1":"Ada Lane","2":"Noor Store","3":"noor.example"}'),
        (2, '{"2":"Noor Store","3":"noor.example"}')
      ) as lead (position, given)
    ), build as (
      insert into list_builds (request_id, sheet_id, rules, leave_out_known, leave_out_do_not_contact,
        requested_count, added_count, price_micros, usage_month, reserved_micros, spent_micros, status)
      select gen_random_uuid(), id, '{"kind":"group"}', true, true, 10000, 2, 1000, '2026-12-01', 0,
        2000, 'finished' from sheet
    ), workflow as (
      insert into workflows (workspace_id, name, start_kind, created_by)
      select id, 'New leads', 'by_hand', 'user_1' from workspace
    )
    insert into events (workspace_id, sheet_id, kind) select workspace_id, id, 'lead_joined_list' from sheet
  `);
  const old = drizzle({ client, casing: 'snake_case' });
  await old.execute(sql`delete from lead_changes`);
  await old.execute(sql`
    with person as (
      insert into people (workspace_id) select workspace_id from sheets, sheet_rows returning id, workspace_id
    ), numbered as (
      select id, workspace_id, row_number() over (order by id) as position from person
    )
    insert into leads (row_id, sheet_id, workspace_id, person_id, name, company, company_domain)
    select sheet_rows.id, sheet_id, workspace_id, numbered.id, "values" ->> '1', 'Noor Store', 'noor.example'
    from sheet_rows join numbered using (position)
  `);

  await migrateDatabase(connectionString);

  const { rows: kept } = await client.query(
    `select list_builds.kind, added_count as added, cost_micros::integer as cost,
      start_signal_id as "startSignal", signal_id as signal
      from list_builds, workflows, events`,
  );
  expect(kept).toEqual([{ kind: 'people', added: 2, cost: 0, startSignal: null, signal: null }]);
  const { rows: changes } = await client.query(
    'select position::integer from lead_changes join sheet_rows on sheet_rows.id = row_id',
  );
  expect(changes).toEqual([{ position: 2 }]);
  const { database, close } = createDatabase(connectionString, () => undefined);
  onTestFinished(() => close());
  await indexLeadChanges(database);
  const { rows: keys } = await client.query(
    `select kind, key from person_keys where kind = 'company_domain'`,
  );
  expect(keys).toEqual([{ kind: 'company_domain', key: 'noor.example' }]);
});

test('goes on with company lists where they stopped, and starts no page again', async () => {
  const { client, connectionString } = await createReleasedServer(beforeCompanySources);
  const any = '{"match":"any","technologies":["salla","zid"]}';
  const all = '{"match":"all","technologies":["salla","tabby"]}';
  await client.query(
    `
    with workspace as (
      insert into workspaces (name) values ('Mine') returning id
    ), sheet as (
      insert into sheets (workspace_id, name) select workspace.id, build from workspace,
        (values ('first'), ('second'), ('both'), ('read')) as list (build) returning id, name
    )
    insert into list_builds (request_id, sheet_id, kind, query, leave_out_known,
      leave_out_do_not_contact, requested_count, price_micros, usage_month, reserved_micros,
      branch, page, pages_read, cursor)
    select gen_random_uuid(), sheet.id, 'companies', query::jsonb, true, true, 10, 2000,
      '2026-12-01', 20000, branch, page, pages_read, cursor
    from sheet join (values
      ('first', $1, 0, 1, 0, null), ('second', $1, 1, 3, 6, 'next'),
      ('both', $2, 0, 2, 1, 'next'), ('read', $1, 2, 1, 7, null)
    ) as build (name, query, branch, page, pages_read, cursor) using (name)
  `,
    [any, all],
  );

  await migrateDatabase(connectionString);

  const { rows } = await client.query(
    `select name, sources from list_builds join sheets on sheets.id = sheet_id order by name`,
  );
  const source = { page: 1, pageSize: 100, cursor: null, isDone: false };
  expect(rows).toEqual([
    { name: 'both', sources: [{ ...source, page: 2, cursor: 'next' }] },
    { name: 'first', sources: [source, source] },
    {
      name: 'read',
      sources: [
        { ...source, page: 8, isDone: true },
        { ...source, isDone: true },
      ],
    },
    {
      name: 'second',
      sources: [
        { ...source, page: 5, isDone: true },
        { ...source, page: 3, cursor: 'next' },
      ],
    },
  ]);
});

test('takes the credits of company lists out of what people from search cost', async () => {
  const { client, connectionString } = await createReleasedServer(beforeSignalCredits);
  await client.query(`
    with workspace as (
      insert into workspaces (name) values ('Mine'), ('Only people') returning id, name
    ), months as (
      insert into credit_months (workspace_id, month, search_spent_micros)
      select id, month::date, spent from workspace join (values
        ('Mine', '2026-11-01', 5000), ('Mine', '2026-12-01', 9000), ('Only people', '2026-12-01', 3000)
      ) as given (owner, month, spent) on owner = name
    ), sheet as (
      insert into sheets (workspace_id, name) select id, 'Leads' from workspace returning id, workspace_id
    ), build as (
      insert into list_builds (request_id, sheet_id, kind, query, sources, leave_out_known,
        leave_out_do_not_contact, requested_count, added_count, price_micros, usage_month,
        reserved_micros, spent_micros, status)
      select gen_random_uuid(), sheet.id, 'companies', '{}', '[{}]', true, true, 10, added, 2000,
        month::date, 0, added * 2000, 'finished'
      from sheet join workspace on workspace.id = workspace_id
      join (values ('2026-11-01', 1), ('2026-12-01', 1), ('2026-12-01', 2)) as given (month, added)
        on name = 'Mine'
      returning id
    ), people as (
      insert into list_builds (request_id, sheet_id, rules, leave_out_known, leave_out_do_not_contact,
        requested_count, added_count, price_micros, usage_month, reserved_micros, spent_micros, status)
      select gen_random_uuid(), id, '{"kind":"group"}', true, true, 10, 3, 1000, '2026-12-01', 0,
        3000, 'finished' from sheet
    )
    select 1
  `);

  await migrateDatabase(connectionString);

  const { rows } = await client.query(
    `select name, month::text, search_spent_micros::integer as people,
      company_spent_micros::integer as companies, signal_spent_micros::integer as signals
      from credit_months join workspaces on workspaces.id = workspace_id order by name, month`,
  );
  expect(rows).toEqual([
    { name: 'Mine', month: '2026-11-01', people: 3000, companies: 2000, signals: 0 },
    { name: 'Mine', month: '2026-12-01', people: 3000, companies: 6000, signals: 0 },
    { name: 'Only people', month: '2026-12-01', people: 3000, companies: 0, signals: 0 },
  ]);
});

test('keeps what a paid signal may spend in a month when a credit gets bigger', async () => {
  const { client, connectionString } = await createReleasedServer(beforeCreditSize);
  await client.query(`
    with workspace as (
      insert into workspaces (name) values ('Mine') returning id
    ), sheet as (
      insert into sheets (workspace_id, name) select id, 'Leads' from workspace
      returning id, workspace_id
    )
    insert into tracked_signals
      (workspace_id, sheet_id, name, kind, settings, credits_per_month, created_by)
    select workspace_id, sheet.id, given.name, given.kind::signal_kind,
      jsonb_build_object('kind', given.kind), given.credits, 'user_1'
    from sheet cross join (values
      ('Hiring', 'job_posted', 100),
      ('Funding', 'funding_raised', 100000),
      ('Meetings', 'meeting', null)
    ) as given (name, kind, credits)
  `);
  await migrateDatabase(connectionString);

  const { rows } = await client.query(
    'select name, monthly_limit_micros::int as micros from tracked_signals order by name',
  );
  expect(rows).toEqual([
    { name: 'Funding', micros: 100_000_000 },
    { name: 'Hiring', micros: 100_000 },
    { name: 'Meetings', micros: null },
  ]);
});
