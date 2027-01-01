import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { createDatabase, indexLeadChanges, migrateDatabase } from '../src/index.ts';
import { createReleasedServer } from './released-server.ts';
import { takeFirst } from './take-first.ts';

export const oldFields = ['name', 'country', 'work_email', 'phone', null] as const;
const idsSchema = z.array(z.object({ id: z.string() }));
export const originsSchema = z.array(z.object({ origins: z.record(z.string(), z.string()) }));

type Values = Partial<Record<'country' | 'name' | 'notes' | 'phone' | 'work_email', string>>;
type ListState = { createdAt?: string; isLive?: boolean; source?: string };
type RowState = {
  foundContacts?: boolean;
  createdAt?: string;
  copyOf?: string;
  isDeleted?: boolean;
};

export async function openOldServer(count: number) {
  const { client, connectionString } = await createReleasedServer(count);

  async function insert(text: string, values: unknown[]) {
    const { rows } = await client.query(text, values);
    return takeFirst(idsSchema.parse(rows)).id;
  }

  const addWorkspace = () =>
    insert(`insert into workspaces (name) values ('Mine') returning id`, []);

  async function addList(
    workspaceId: string,
    { createdAt = '2026-12-01', isLive = false, source = 'csv' }: ListState = {},
  ) {
    const sheetId = await insert(
      `insert into sheets (workspace_id, name, source, next_column_key, created_at, is_live, rules)
        values ($1, 'Leads', $2::list_source, 6, $3, $4, case when $4 then '{}'::jsonb end)
        returning id`,
      [workspaceId, source, createdAt, isLive],
    );
    await client.query(
      `insert into sheet_columns (sheet_id, key, name, kind, position, field)
        select $1, key, coalesce(field, 'Notes'), 'text', key, field::lead_field
        from unnest($2::text[]) with ordinality as header (field, key)`,
      [sheetId, oldFields],
    );
    return sheetId;
  }

  async function addRow(sheetId: string, values: Values, state: RowState = {}) {
    const { foundContacts = false, createdAt = '2026-12-02', copyOf, isDeleted = false } = state;
    const stored = Object.fromEntries(
      oldFields.flatMap((field, index) => {
        const value = values[field ?? 'notes'];
        return value === undefined ? [] : [[String(index + 1), value]];
      }),
    );
    const id = await insert(
      `insert into sheet_rows (sheet_id, position, "values", has_found_contacts, created_at, deleted_at)
        values ($1, (select count(*) + 1 from sheet_rows where sheet_id = $1), $2, $3, $4, $5)
        returning id`,
      [sheetId, JSON.stringify(stored), foundContacts, createdAt, isDeleted ? createdAt : null],
    );
    if (copyOf !== undefined) {
      await client.query(
        `update sheet_rows set lead_id = (select lead_id from sheet_rows where id = $2) where id = $1`,
        [id, copyOf],
      );
    }
    return id;
  }

  async function addBuild(sheetId: string, kind: string, from: string, until: string | null) {
    await client.query(
      `insert into list_builds (request_id, sheet_id, kind, rules, query, sources, leave_out_known,
        leave_out_do_not_contact, requested_count, price_micros, usage_month, reserved_micros,
        status, created_at, finished_at)
        select gen_random_uuid(), $1, $2::text::build_kind,
          case when $2::text = 'people' then '{}'::jsonb end,
          case when $2::text = 'companies' then '{}'::jsonb end,
          case when $2::text = 'people' then '[]'::jsonb else '[{}]'::jsonb end,
          true, true, 10, 1000, '2026-12-01', 0,
          (case when $4::text is null then 'running' else 'finished' end)::build_status,
          $3::timestamptz, $4::timestamptz`,
      [sheetId, kind, from, until],
    );
  }

  async function addLookup(
    rowId: string,
    lookup: { field: string; output: string; value: string; outcome: string; endpointId: string },
    isInCell = false,
  ) {
    const { endpointId, field, outcome, output, value } = lookup;
    const runId = await insert(
      `with cell as (
          select sheet_rows.sheet_id, sheet_columns.id as column_id from sheet_rows
          join sheet_columns on sheet_columns.sheet_id = sheet_rows.sheet_id
          where sheet_rows.id = $1 and field = $2::lead_field
        ), version as (
          insert into waterfall_versions (sheet_id, output) select sheet_id, $3::output_kind from cell
          returning id, sheet_id
        )
        insert into runs (sheet_id, version_id, column_name, kind, status)
        select sheet_id, id, 'Column', 'full', 'finished' from version returning id`,
      [rowId, field, output],
    );
    const lookupId = await insert(
      `with cell as (
          insert into run_cells (sheet_id, run_id, row_id, ordinal, status)
          select sheet_id, id, $2, 1, 'found' from runs where id = $1
        )
        insert into lookups (run_id, endpoint_id, input_hash, pass, status, owner_row_id, usage_month,
          token_fingerprint, reserved_micros, cost_micros, cost_source, value)
        values ($1, $3, 'hash', 1, 'found', $2, '2026-12-01', 'token', 0, 0, 'treg', $4) returning id`,
      [runId, rowId, endpointId, value],
    );
    await client.query(
      `insert into attempts (run_id, row_id, pass, position, lookup_id, outcome)
        values ($1, $2, 1, 1, $3, $4::attempt_outcome)`,
      [runId, rowId, lookupId, outcome],
    );
    if (isInCell) {
      await client.query(
        `insert into enriched_cells (sheet_id, row_id, column_id, status, run_id, value_run_id, value_endpoint_id)
          select runs.sheet_id, $2, sheet_columns.id, 'found', runs.id, runs.id, $3 from runs
          join sheet_columns on sheet_columns.sheet_id = runs.sheet_id and field = $4::lead_field
          where runs.id = $1`,
        [runId, rowId, endpointId, field],
      );
    }
    return runId;
  }

  async function addToIndex(rowId: string, country: string) {
    await client.query(
      `with person as (
          insert into people (workspace_id) select workspace_id from sheet_rows
          join sheets on sheets.id = sheet_id where sheet_rows.id = $1
          returning id, workspace_id
        )
        insert into leads (row_id, sheet_id, workspace_id, person_id, country)
        select sheet_rows.id, sheet_id, workspace_id, person.id, $2
        from sheet_rows cross join person where sheet_rows.id = $1`,
      [rowId, country],
    );
  }

  async function readVersion(rowId: string) {
    const { rows } = await client.query(`select xmin::text as id from sheet_rows where id = $1`, [
      rowId,
    ]);
    return takeFirst(idsSchema.parse(rows)).id;
  }

  async function readOrigins(rowId: string) {
    const { rows } = await client.query(`select origins from sheet_rows where id = $1`, [rowId]);
    const { origins } = takeFirst(originsSchema.parse(rows));
    return Object.fromEntries(
      Object.entries(origins).map(([key, origin]) => [
        oldFields[Number(key) - 1] ?? 'notes',
        origin,
      ]),
    );
  }

  return {
    ...{ addBuild, addList, addLookup, addRow, addToIndex, addWorkspace },
    ...{ client, connectionString, readOrigins, readVersion },
    upgrade: () => migrateDatabase(connectionString),
    async indexAll() {
      const { database, close } = createDatabase(connectionString, () => undefined);
      onTestFinished(() => close());
      while ((await indexLeadChanges(database)).hasMore) {
        await Promise.resolve();
      }
    },
  };
}
