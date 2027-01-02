import { expect, test } from 'vitest';
import { z } from 'zod';
import { migrateDatabase } from '../src/index.ts';
import { createReleasedServer } from './released-server.ts';

const beforeLeftOut = 29;
const countsSchema = z.array(z.object({ count: z.number(), groups: z.array(z.unknown()) }));

test('the history keeps how many were left out, and the groups start empty', async () => {
  const { client, connectionString } = await createReleasedServer(beforeLeftOut);
  await client.query(`
    with workspace as (insert into workspaces (name) values ('Mine') returning id),
    audience as (
      insert into audiences (workspace_id, request_id, name, matches_name, matches_email,
        matches_phone, daily_minute, next_check_at, created_by, created_by_name)
      select id, gen_random_uuid(), 'Buyers', false, true, false, 360, now(), 'user_1', 'Ada'
      from workspace returning id, workspace_id
    ),
    target as (
      insert into audience_targets (workspace_id, audience_id, platform, external_account_id)
      select workspace_id, id, 'meta', '5001' from audience returning id
    )
    insert into audience_syncs (target_id, kind, revision, status, without_details_count, finished_at)
    select target.id, 'daily', 1, 'finished', counted, now() from target, (values (7), (0)) as counts(counted)
  `);

  await migrateDatabase(connectionString);

  const { rows } = await client.query(
    `select left_out_count as count, left_out as groups from audience_syncs
      join audience_targets on audience_targets.id = target_id order by left_out_count`,
  );
  expect(countsSchema.parse(rows)).toEqual([
    { count: 0, groups: [] },
    { count: 7, groups: [] },
  ]);
});
