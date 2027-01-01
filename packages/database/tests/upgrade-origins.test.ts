import { expect, onTestFinished, test } from 'vitest';
import { z } from 'zod';
import { createDatabase, indexLeadChanges, migrateDatabase } from '../src/index.ts';
import { createReleasedServer } from './released-server.ts';
import { takeFirst } from './take-first.ts';

const beforeOrigins = 25;
const fields = ['name', 'country', 'work_email', 'phone', null] as const;
const allOf = (origin: string) =>
  Object.fromEntries(fields.flatMap((field) => (field === null ? [] : [[field, origin]])));
const idsSchema = z.array(z.object({ id: z.string() }));
const indexSchema = z.array(
  z.object({ id: z.string(), origins: z.record(z.string(), z.string()) }),
);
const originsSchema = z.array(z.object({ origins: z.record(z.string(), z.string()) }));

type Values = Partial<Record<'country' | 'name' | 'notes' | 'phone' | 'work_email', string>>;
type ListState = { createdAt?: string; isLive?: boolean; source?: string };
type RowState = {
  foundContacts?: boolean;
  createdAt?: string;
  copyOf?: string;
  isDeleted?: boolean;
};

const wideSpaces = ['\u00a0', '\u2007', '\u202f', '\u3000', '\ufeff'];
const ada = { name: 'Ada', country: 'Germany', work_email: 'ada@acme.com', phone: '+49 30 1' };

async function openOldServer() {
  const { client, connectionString } = await createReleasedServer(beforeOrigins);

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
      [sheetId, fields],
    );
    return sheetId;
  }

  async function addRow(sheetId: string, values: Values, state: RowState = {}) {
    const { foundContacts = false, createdAt = '2026-12-02', copyOf, isDeleted = false } = state;
    const stored = Object.fromEntries(
      fields.flatMap((field, index) => {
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
      Object.entries(origins).map(([key, origin]) => [fields[Number(key) - 1] ?? 'notes', origin]),
    );
  }

  return {
    ...{ addBuild, addList, addLookup, addRow, addToIndex, addWorkspace },
    ...{ client, readOrigins, readVersion },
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

const finder = {
  ...{ field: 'work_email', output: 'work_email', value: 'found@acme.com' },
  ...{ outcome: 'accepted', endpointId: 'finder' },
};
const dialer = {
  ...{ field: 'phone', output: 'phone_number', value: '+49 (30) 222' },
  ...{ outcome: 'accepted', endpointId: 'dialer' },
};

test('knows the details that a lookup found, also in other lists of the workspace', async () => {
  const server = await openOldServer();
  const { addList, addLookup, addRow, client, readOrigins } = server;
  const workspaceId = await server.addWorkspace();
  const sheetId = await addList(workspaceId);
  const filled = await addRow(sheetId, { ...ada, work_email: 'odd@acme.com' });
  await addLookup(filled, { ...finder, value: 'another@acme.com' }, true);
  const typed = await addRow(sheetId, { ...ada, work_email: 'typed@acme.com' });
  await addLookup(typed, finder);
  await addLookup(typed, dialer);
  await addLookup(typed, { ...finder, value: 'refused@acme.com', outcome: 'rejected' });
  await client.query(
    `insert into email_checks (workspace_id, email, verification) values ($1, 'checked@acme.com', 'verified')`,
    [workspaceId],
  );
  const otherId = await addList(workspaceId);
  const sameTexts = await addRow(otherId, { work_email: ' Found@ACME.com', phone: '+4930222' });
  const checked = await addRow(otherId, { work_email: 'Checked@acme.com', phone: '222' });
  const refused = await addRow(otherId, { work_email: 'refused@acme.com' });
  const stranger = await addRow(await addList(await server.addWorkspace()), {
    work_email: 'found@acme.com',
    phone: '+4930222',
  });
  const noted = await addRow(otherId, { notes: 'found@acme.com', name: 'found@acme.com' });

  await server.upgrade();

  expect(await readOrigins(filled)).toEqual({ work_email: 'finder' });
  expect(await readOrigins(typed)).toEqual({});
  expect(await readOrigins(sameTexts)).toEqual({ work_email: 'finder', phone: 'dialer' });
  expect(await readOrigins(checked)).toEqual({ work_email: 'unknown' });
  expect(await readOrigins(refused)).toEqual({});
  expect(await readOrigins(stranger)).toEqual({});
  expect(await readOrigins(noted)).toEqual({});
});

test('knows a founder name and a personal email that a lookup found, in name and email', async () => {
  const server = await openOldServer();
  const { addList, addLookup, addRow, readOrigins } = server;
  const workspaceId = await server.addWorkspace();
  const sheetId = await addList(workspaceId);
  const store = await addRow(sheetId, { notes: 'Noor' });
  const named = { ...finder, output: 'founder_name', value: 'Ada Lane', endpointId: 'namer' };
  const mailbox = { ...finder, output: 'personal_email', value: 'ada@gmail.com' };
  await addLookup(store, named);
  await addLookup(store, { ...named, value: 'Bob', outcome: 'rejected' });
  await addLookup(store, { ...mailbox, endpointId: 'mailbox' });
  const people = await addList(workspaceId);
  const imported = await addRow(people, { name: 'ADA Lane', work_email: 'Ada@gmail.com' });
  const other = await addRow(people, { name: 'Bob', work_email: 'Ada Lane' });
  const stranger = await addRow(await addList(await server.addWorkspace()), {
    ...{ name: 'Ada Lane', work_email: 'ada@gmail.com' },
  });

  await server.upgrade();

  expect(await readOrigins(imported)).toEqual({ name: 'namer', work_email: 'mailbox' });
  for (const rowId of [store, other, stranger]) {
    expect(await readOrigins(rowId)).toEqual({});
  }
});

test('the founder columns get their source, also in a copy whose lead is gone', async () => {
  const server = await openOldServer();
  const { addList, addLookup, addRow, addToIndex, client } = server;
  const workspaceId = await server.addWorkspace();
  async function addStores() {
    const sheetId = await addList(workspaceId);
    await client.query(
      `insert into sheet_columns (sheet_id, key, name, kind, position, field)
        values ($1, 6, 'Founder name', 'text', 6, 'founder_name'),
          ($1, 7, 'Personal email', 'text', 7, 'personal_email')`,
      [sheetId],
    );
    return sheetId;
  }
  async function addStore(sheetId: string, copyOf?: string) {
    const rowId = await addRow(sheetId, {}, copyOf === undefined ? {} : { copyOf });
    await client.query(`update sheet_rows set "values" = $2 where id = $1`, [
      rowId,
      JSON.stringify({ 6: 'Ada Lane', 7: 'ada@gmail.com' }),
    ]);
    await addToIndex(rowId, 'Oman');
    return rowId;
  }
  const storesId = await addStores();
  const found = await addStore(storesId);
  const named = { ...finder, value: 'Ada Lane', endpointId: 'namer' };
  await addLookup(found, { ...named, field: 'founder_name', output: 'founder_name' }, true);
  const lost = await addStore(storesId);
  const copiesId = await addStores();
  const copy = await addStore(copiesId, found);
  const lostCopy = await addStore(copiesId, lost);
  await client.query('delete from sheet_rows where id = $1', [lost]);

  await server.upgrade();

  const readKeys = async (rowId: string) => {
    const { rows } = await client.query(
      `select sheet_rows.origins from sheet_rows where id = $1
        union all select leads.origins from leads where row_id = $1`,
      [rowId],
    );
    return originsSchema.parse(rows).map(({ origins }) => origins);
  };
  expect(await readKeys(found)).toEqual([{ 6: 'namer' }, {}]);
  expect(await readKeys(copy)).toEqual([{ 6: 'namer' }, {}]);
  expect(await readKeys(lostCopy)).toEqual([{ 6: 'unknown', 7: 'unknown' }, {}]);
});

test('counts what a store search or a people search added as found', async () => {
  const server = await openOldServer();
  const { addBuild, addList, addRow, readOrigins } = server;
  const workspaceId = await server.addWorkspace();
  const stores = await addList(workspaceId, { source: 'technology' });
  await addBuild(stores, 'companies', '2026-12-01', '2026-12-10');
  const store = await addRow(stores, { ...ada, phone: 'n/a' }, { foundContacts: true });
  const unmarked = await addRow(stores, { name: 'Bob', work_email: 'bob@acme.com' });
  const importedLater = await addRow(
    stores,
    { name: 'Bob', work_email: 'late@acme.com' },
    { createdAt: '2026-12-11' },
  );
  const people = await addList(workspaceId);
  await addBuild(people, 'people', '2026-12-05', '2026-12-06');
  await addBuild(people, 'people', '2026-12-20', null);
  const before = await addRow(people, ada, { createdAt: '2026-12-04' });
  const during = await addRow(
    people,
    { ...ada, work_email: 'own@acme.com' },
    { createdAt: '2026-12-05T12:00:00Z' },
  );
  const after = await addRow(people, { name: 'Ada' }, { createdAt: '2026-12-07' });
  const running = await addRow(
    people,
    { name: 'Ada' },
    { createdAt: '2026-12-21', isDeleted: true },
  );
  const sameEmail = await addRow(await addList(workspaceId), ada);

  await server.upgrade();

  expect(await readOrigins(store)).toEqual({
    country: 'store_catalog',
    work_email: 'store_catalog',
  });
  expect(await readOrigins(unmarked)).toEqual({ work_email: 'store_catalog' });
  expect(await readOrigins(importedLater)).toEqual({});
  expect(await readOrigins(during)).toEqual({ name: 'people_search', country: 'people_search' });
  expect(await readOrigins(after)).toEqual({});
  expect(await readOrigins(running)).toEqual({ name: 'people_search' });
  for (const rowId of [before, sameEmail]) {
    expect(await readOrigins(rowId)).toEqual({ work_email: 'store_catalog' });
  }
});

test('copies follow their lead, and count as found when it is gone', async () => {
  const server = await openOldServer();
  const { addBuild, addList, addLookup, addRow, client, readOrigins } = server;
  const workspaceId = await server.addWorkspace();
  const own = await addRow(await addList(workspaceId), ada);
  const people = await addList(workspaceId, { source: 'people_search' });
  await addBuild(people, 'people', '2026-12-01', '2026-12-03');
  const searched = await addRow(people, { name: 'Bob', country: 'Egypt' });
  const looked = await addRow(await addList(workspaceId), { name: 'Cleo', phone: '030222' });
  await addLookup(looked, { ...dialer, value: '030222' }, true);
  const lost = await addRow(await addList(workspaceId), ada);
  const targetId = await addList(workspaceId);
  const ownCopy = await addRow(targetId, { ...ada, work_email: 'ADA@acme.com' }, { copyOf: own });
  const changedCopy = await addRow(
    await addList(workspaceId),
    { ...ada, work_email: 'new@acme.com' },
    { copyOf: own },
  );
  const movedCopy = await addRow(
    await addList(workspaceId),
    { ...ada, name: 'Ada Lane', country: 'United States' },
    { copyOf: own },
  );
  const searchedCopy = await addRow(
    targetId,
    { name: 'Bobby', country: 'Egypt', phone: '030333' },
    { copyOf: searched },
  );
  const lookedCopy = await addRow(targetId, { name: 'Cleo', phone: '030222' }, { copyOf: looked });
  const lostCopy = await addRow(targetId, ada, { copyOf: lost });
  await client.query('delete from sheet_rows where id = $1', [lost]);
  const savedId = await addList(workspaceId, { source: 'leads', createdAt: '2026-12-09' });
  const saved = await addRow(savedId, ada, { createdAt: '2026-12-09' });
  const addedLater = await addRow(savedId, ada, { createdAt: '2026-12-11' });

  await server.upgrade();

  expect(await readOrigins(own)).toEqual({});
  expect(await readOrigins(ownCopy)).toEqual({});
  expect(await readOrigins(changedCopy)).toEqual({ work_email: 'unknown' });
  expect(await readOrigins(movedCopy)).toEqual({ name: 'unknown', country: 'unknown' });
  expect(await readOrigins(searchedCopy)).toEqual({
    ...{ name: 'people_search', country: 'people_search' },
    phone: 'unknown',
  });
  expect(await readOrigins(lookedCopy)).toEqual({ phone: 'dialer' });
  expect(await readOrigins(lostCopy)).toEqual(allOf('unknown'));
  expect(await readOrigins(saved)).toEqual(allOf('unknown'));
  expect(await readOrigins(addedLater)).toEqual({});
});

test('a copy with the country as the index spells it stays own', async () => {
  const server = await openOldServer();
  const { addBuild, addList, addRow, addToIndex, readOrigins } = server;
  const workspaceId = await server.addWorkspace();
  const sheetId = await addList(workspaceId);
  const own = await addRow(sheetId, { name: 'Ada', country: 'US' });
  await addToIndex(own, 'United States');
  const german = await addRow(sheetId, { name: 'Bob', country: 'DE' });
  await addToIndex(german, 'Germany');
  const people = await addList(workspaceId, { source: 'people_search' });
  await addBuild(people, 'people', '2026-12-01', '2026-12-03');
  const searched = await addRow(people, { name: 'Cleo', country: 'US' });
  await addToIndex(searched, 'United States');
  const state = { createdAt: '2026-12-09' };
  const savedId = await addList(workspaceId, { ...state, source: 'leads' });
  const secondId = await addList(workspaceId, { ...state, source: 'leads' });
  const american = { name: 'Ada', country: 'United States' };
  const copy = await addRow(savedId, american, { ...state, copyOf: own });
  const renamed = { name: 'United States', country: 'United States' };
  const renamedCopy = await addRow(secondId, renamed, { ...state, copyOf: own });
  const moved = { name: 'Bob', country: 'United States' };
  const movedCopy = await addRow(savedId, moved, { ...state, copyOf: german });
  const found = { name: 'Cleo', country: 'United States' };
  const foundCopy = await addRow(savedId, found, { ...state, copyOf: searched });

  await server.upgrade();

  expect(await readOrigins(copy)).toEqual({});
  expect(await readOrigins(renamedCopy)).toEqual({ name: 'unknown' });
  expect(await readOrigins(movedCopy)).toEqual({ country: 'unknown' });
  expect(await readOrigins(foundCopy)).toEqual({ name: 'people_search', country: 'people_search' });
});

test('members of a saved search follow their lead', async () => {
  const server = await openOldServer();
  const { addList, addRow, readOrigins } = server;
  const workspaceId = await server.addWorkspace();
  const own = await addRow(await addList(workspaceId), ada);
  const store = { country: 'Oman', work_email: 'shop@acme.com', phone: '+968 1' };
  const found = await addRow(await addList(workspaceId), store, { foundContacts: true });
  const liveId = await addList(workspaceId, { source: 'leads', isLive: true });
  const ownMember = await addRow(liveId, ada, { copyOf: own });
  const foundMember = await addRow(liveId, store, { copyOf: found });
  const lostMember = await addRow(liveId, { name: 'Bob', work_email: 'bob@acme.com' });

  await server.upgrade();

  expect(await readOrigins(ownMember)).toEqual({});
  expect(await readOrigins(foundMember)).toEqual(await readOrigins(found));
  expect(await readOrigins(foundMember)).toMatchObject({ work_email: 'store_catalog' });
  expect(await readOrigins(lostMember)).toEqual({ name: 'unknown', work_email: 'unknown' });
});

test('remembers the details of a deleted column, and leaves its own rows alone', async () => {
  const server = await openOldServer();
  const { addList, addRow, client, readOrigins } = server;
  const workspaceId = await server.addWorkspace();
  const storesId = await addList(workspaceId);
  const shop = { name: 'Shop', work_email: 'shop@acme.com', phone: '+968 1' };
  const store = await addRow(storesId, shop, { foundContacts: true });
  await client.query(
    `update sheet_columns set deleted_at = now() where sheet_id = $1 and field = 'work_email'`,
    [storesId],
  );
  await client.query(
    `insert into sheet_columns (sheet_id, key, name, kind, position, field)
      values ($1, 6, 'Email', 'text', 6, 'work_email')`,
    [storesId],
  );
  const imported = await addRow(await addList(workspaceId), shop);
  const copy = await addRow(await addList(workspaceId), shop, { copyOf: store });

  await server.upgrade();

  expect(await readOrigins(store)).toEqual({ phone: 'store_catalog' });
  for (const rowId of [imported, copy]) {
    expect(await readOrigins(rowId)).toMatchObject({
      ...{ work_email: 'store_catalog', phone: 'store_catalog' },
    });
  }
});

test('a cell keeps its source after a run that found nothing, and loses it when it is typed', async () => {
  const server = await openOldServer();
  const { addList, addLookup, addRow, client, readOrigins } = server;
  const sheetId = await addList(await server.addWorkspace());
  const again = await addRow(sheetId, { ...ada, work_email: 'odd@acme.com' });
  await addLookup(again, finder, true);
  const emptyRunId = await addLookup(again, { ...dialer, outcome: 'rejected' });
  await client.query(
    `update enriched_cells set status = 'not_found', run_id = $2 where row_id = $1`,
    [again, emptyRunId],
  );
  const typed = await addRow(sheetId, { ...ada, work_email: 'typed@acme.com' });
  await addLookup(typed, finder, true);
  await client.query(
    `update enriched_cells set value_run_id = null, value_endpoint_id = null, edited_at = now()
      where row_id = $1`,
    [typed],
  );

  await server.upgrade();

  expect(await readOrigins(again)).toEqual({ work_email: 'finder' });
  expect(await readOrigins(typed)).toEqual({});
});

test('spaces that the index removes do not hide a found email, and are no detail', async () => {
  const server = await openOldServer();
  const { addList, addRow, client, readOrigins } = server;
  const workspaceId = await server.addWorkspace();
  await client.query(
    `insert into email_checks (workspace_id, email, verification) values ($1, 'ada@acme.com', 'verified')`,
    [workspaceId],
  );
  const sheetId = await addList(workspaceId);
  const rowIds = [];
  for (const space of wideSpaces) {
    const values = { work_email: `${space}ada@acme.com${space}` };
    const blanks = { country: space, phone: `${space}n/a` };
    rowIds.push({
      typed: await addRow(sheetId, values),
      store: await addRow(sheetId, blanks, { foundContacts: true }),
    });
  }

  await server.upgrade();

  for (const { store, typed } of rowIds) {
    expect(await readOrigins(typed)).toEqual({ work_email: 'unknown' });
    expect(await readOrigins(store)).toEqual({});
  }
});

test('fills the index, asks for all lists again and rewrites no row that stays', async () => {
  const server = await openOldServer();
  const { addList, addRow, client, readVersion } = server;
  const workspaceId = await server.addWorkspace();
  const sheetId = await addList(workspaceId);
  const own = await addRow(sheetId, ada);
  const store = { ...ada, country: 'Oman', work_email: 'shop@acme.com', phone: '+968 1' };
  const found = await addRow(sheetId, store, { foundContacts: true });
  const deletedId = await addList(workspaceId);
  await addRow(deletedId, ada);
  await client.query('update sheets set deleted_at = now() where id = $1', [deletedId]);
  await client.query(
    `with person as (insert into people (workspace_id) select $1 from generate_series(1, 2) returning id),
      numbered as (select id, row_number() over (order by id) as position from person)
      insert into leads (row_id, sheet_id, workspace_id, person_id, name, country, work_email, phone)
      select sheet_rows.id, sheet_id, $1, numbered.id, "values" ->> '1', "values" ->> '2',
        "values" ->> '3', "values" ->> '4'
      from sheet_rows join numbered using (position) where sheet_id = $2`,
    [workspaceId, sheetId],
  );
  await client.query('delete from lead_changes');
  const [ownVersion, foundVersion] = [await readVersion(own), await readVersion(found)];
  const readIndex = async () => {
    const { rows } = await client.query(
      'select row_id as id, origins from leads order by work_email',
    );
    return indexSchema.parse(rows);
  };
  const indexed = [
    { id: own, origins: {} },
    {
      id: found,
      origins: { country: 'store_catalog', work_email: 'store_catalog', phone: 'store_catalog' },
    },
  ];

  await server.upgrade();

  expect(await readVersion(own)).toBe(ownVersion);
  expect(await readVersion(found)).not.toBe(foundVersion);
  expect(await readIndex()).toEqual(indexed);
  const { rows } = await client.query(
    'select sheet_id as "sheetId", row_id as "rowId" from lead_changes',
  );
  expect(rows).toEqual([{ sheetId, rowId: null }]);
  await server.indexAll();
  expect(await readIndex()).toEqual(indexed);
});
