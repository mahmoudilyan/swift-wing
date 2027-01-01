type Query = (text: string, values: unknown[]) => Promise<unknown>;

const fields = ['name', 'company', 'work_email', 'phone', 'country'];
const foundCount = 100_000;
const personCount = 50_000;

async function addSheet(query: Query, workspaceId: string, isSavedSearch: boolean) {
  const sheetId = crypto.randomUUID();
  await query(
    `insert into sheets (id, workspace_id, name, source, is_live, rules, next_column_key)
     select $1::uuid, $2, 'Filled ' || $1::text, (case when $3::boolean then 'leads' else 'csv' end)::list_source,
       $3::boolean, case when $3::boolean then '{"match": "all", "rules": []}'::jsonb end, 10`,
    [sheetId, workspaceId, isSavedSearch],
  );
  await query(
    `insert into sheet_columns (sheet_id, key, kind, field, name, position)
     select $1, place, 'text', field::lead_field, field, place
     from unnest($2::text[]) with ordinality as added (field, place)`,
    [sheetId, fields],
  );
  return sheetId;
}

export async function addOwnPeople(
  query: Query,
  { sheetId, count = personCount }: { sheetId: string; count?: number },
): Promise<void> {
  await query(
    `with keys as (
       select jsonb_object_agg(field, key::text) as of from sheet_columns
       where sheet_id = $1 and field is not null
     )
     insert into sheet_rows (sheet_id, position, values)
     select $1, n, jsonb_build_object(
       of->>'name', 'Person Number' || n, of->>'company', 'Company ' || n,
       of->>'work_email', 'person' || n || '@big.example',
       of->>'phone', '+1 212 ' || (2000000 + n), of->>'country', 'United States')
     from keys, generate_series(1, $2::integer) n`,
    [sheetId, count],
  );
}

export async function addFoundPeople(query: Query, workspaceId: string): Promise<string> {
  const sheetId = await addSheet(query, workspaceId, false);
  await query(
    `insert into sheet_rows (sheet_id, position, values, origins)
     select $1, n, jsonb_build_object('1', 'Found Person' || n, '2', 'Shop ' || n,
       '3', 'found' || n || '@shop.example', '4', '+1646' || (2000000 + n), '5', 'United States'),
       '{"3": "finder", "4": "finder"}'::jsonb
     from generate_series(1, $2::integer) n`,
    [sheetId, foundCount],
  );
  await query(
    `insert into people (id, workspace_id)
     select md5($1::text || n)::uuid, $1::text::uuid from generate_series(1, $2::integer) n`,
    [workspaceId, foundCount],
  );
  await query(
    `insert into leads (row_id, sheet_id, workspace_id, person_id, name, company, work_email,
       phone, country, origins)
     select id, sheet_id, $1::text::uuid,
       md5($1::text || case when position > $3::integer and position % 2 = 0
         then position - $3::integer else position end)::uuid,
       values->>'1', values->>'2', values->>'3', values->>'4', values->>'5',
       '{"work_email": "finder", "phone": "finder"}'::jsonb
     from sheet_rows where sheet_id = $2`,
    [workspaceId, sheetId, personCount],
  );
  await query(
    `insert into found_contacts (workspace_id, kind, value_hash, source)
     select $1::text::uuid, kind::found_contact_kind,
       encode(sha256(convert_to($1::text || ' ' || kind || ' ' || value, 'UTF8')), 'hex'), 'finder'
     from sheet_rows, lateral (values ('email', values->>'3'), ('phone', ltrim(values->>'4', '+')))
       as found (kind, value)
     where sheet_id = $2`,
    [workspaceId, sheetId],
  );
  return sheetId;
}

export async function addSavedSearch(
  query: Query,
  { workspaceId, foundSheetId }: { workspaceId: string; foundSheetId: string },
): Promise<string> {
  const sheetId = await addSheet(query, workspaceId, true);
  await addOwnPeople(query, { sheetId });
  await query(
    `insert into live_list_leads (sheet_id, person_id, row_id, source_row_id)
     select $2::uuid, leads.person_id, shown.id, leads.row_id
     from sheet_rows shown
     join sheet_rows source on source.sheet_id = $3 and source.position = shown.position
     join leads on leads.row_id = source.id and leads.person_id = md5($1::text || shown.position)::uuid
     where shown.sheet_id = $2`,
    [workspaceId, sheetId, foundSheetId],
  );
  await query('analyze', []);
  return sheetId;
}
