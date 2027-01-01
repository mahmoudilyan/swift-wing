import { expect, test } from 'vitest';
import { z } from 'zod';
import { createDatabase, indexLeadChanges, migrateDatabase } from '../src/index.ts';
import { createReleasedServer } from './released-server.ts';
import { takeFirst } from './take-first.ts';

const beforeAgreement = 25;
const idSchema = z.array(z.object({ id: z.string() }));
const permissionSchema = z.array(z.object({ kind: z.string(), answers: z.array(z.string()) }));
const columnSchema = z.array(z.object({ name: z.string() }));
const rules = {
  ...{ kind: 'group', id: 'top', match: 'all' },
  rules: [{ kind: 'rule', id: 'a', field: 'name', operator: 'is_not_empty', values: [] }],
};

test('old permissions stay without an answer, and an old saved search gets the new columns', async () => {
  const { client, connectionString } = await createReleasedServer(beforeAgreement);
  const insert = async (text: string, values: unknown[]) =>
    takeFirst(idSchema.parse((await client.query(text, values)).rows)).id;
  const workspaceId = await insert(
    `insert into workspaces (name) values ('Mine') returning id`,
    [],
  );
  const addSheet = (source: string, isLive: boolean) =>
    insert(
      `insert into sheets (workspace_id, name, source, is_live, rules, next_column_key)
        values ($1, $2::text, $2::text::list_source, $3, $4, 2) returning id`,
      [workspaceId, source, isLive, isLive ? JSON.stringify(rules) : null],
    );
  const addNameColumn = (sheetId: string) =>
    insert(
      `insert into sheet_columns (sheet_id, key, name, kind, position, field)
        values ($1, 1, 'Name', 'text', 1, 'name') returning id`,
      [sheetId],
    );
  const sourceId = await addSheet('csv', false);
  const savedId = await addSheet('leads', true);
  await addNameColumn(sourceId);
  await addNameColumn(savedId);
  await insert(
    `insert into audience_permissions
      (workspace_id, audience_name, kind, wording, platforms, matched_by, given_by, given_by_name)
      values ($1, 'Buyers', 'ads_use', 'We may', '{meta}', '{email}', 'user_1', 'Ada') returning id`,
    [workspaceId],
  );

  await migrateDatabase(connectionString);
  await insert(
    `insert into sheet_rows (sheet_id, position, values) values ($1, 1, '{"1":"Ada"}') returning id`,
    [sourceId],
  );
  const { database, close } = createDatabase(connectionString, console.error);
  try {
    while ((await indexLeadChanges(database)).hasMore) {
      await Promise.resolve();
    }
  } finally {
    await close();
  }

  const permissions = await client.query('select kind, answers from audience_permissions');
  expect(permissionSchema.parse(permissions.rows)).toEqual([{ kind: 'ads_use', answers: [] }]);
  const columns = await client.query(
    `select name from sheet_columns where sheet_id = $1 and field in ('agreed_to_ads_on', 'ads_agreement')
      order by position`,
    [savedId],
  );
  expect(columnSchema.parse(columns.rows).map(({ name }) => name)).toEqual([
    'Agreed to ads on',
    'How they agreed to ads',
  ]);
});
