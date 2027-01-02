import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  audienceMembers,
  audiencePermissions,
  audiences,
  audienceSyncs,
  audienceTargets,
  connections,
  connectionSignIns,
  sheetRows,
  sheets,
  waterfallVersions,
} from '../src/schema/index.ts';
import { createAudience, newAudience, newConnection } from './audience-fixture.ts';
import { expectRefusal } from './expect-refusal.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

async function createConnection(workspaceId: string) {
  return takeFirst(
    await database
      .insert(connections)
      .values(newConnection(workspaceId))
      .returning({ id: connections.id }),
  ).id;
}

test('allows one live account per platform and a new one after closing it', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const id = await createConnection(workspaceId);
  const change = (values: Partial<typeof connections.$inferInsert>) =>
    database.update(connections).set(values).where(eq(connections.id, id));

  await expectRefusal(
    database.insert(connections).values(newConnection(workspaceId)),
    'connections_one_live',
  );
  await expectRefusal(change({ status: 'closed' }), 'connections_wiped');
  await change({ status: 'closed', accessToken: null, closedAt: new Date() });

  await expect(createConnection(workspaceId)).resolves.toBeDefined();
});

test('refuses a connected account without a token and an unexplained sign-out', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const connection = newConnection(workspaceId);

  await expectRefusal(
    database.insert(connections).values({ ...connection, accessToken: null }),
    'connections_token',
  );
  await expectRefusal(
    database.insert(connections).values({ ...connection, status: 'signed_out' }),
    'connections_signed_out',
  );
});

test('refuses a sign-in for the account of another workspace', async () => {
  const mine = await createSheetFixture(database);
  const theirs = await createSheetFixture(database);
  const signIn = {
    workspaceId: mine.workspaceId,
    userId: 'user_1',
    platform: 'linkedin' as const,
    returnTo: '/ads',
    expiresAt: new Date(),
  };

  await expectRefusal(
    database.insert(connectionSignIns).values({
      ...signIn,
      stateHash: randomUUID(),
      connectionId: await createConnection(theirs.workspaceId),
    }),
    'connection_sign_ins_workspace_id_connection_id_connections_work',
  );
  await expectRefusal(
    database
      .insert(connectionSignIns)
      .values({ ...signIn, stateHash: randomUUID(), accessToken: 'ciphertext' }),
    'connection_sign_ins_choosing',
  );
});

test('makes an audience once per request and name', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const audience = { ...newAudience(workspaceId), name: 'Buyers' };
  await database.insert(audiences).values(audience);

  await expectRefusal(
    database.insert(audiences).values({ ...audience, name: 'Other' }),
    'audiences_requestId_unique',
  );
  await expectRefusal(
    database.insert(audiences).values({ ...audience, requestId: randomUUID(), name: 'BUYERS' }),
    'audiences_name',
  );
  await expectRefusal(
    database.insert(audiences).values({ ...newAudience(workspaceId), matchesEmail: false }),
    'audiences_matches',
  );
});

test('refuses an audience from the list of another workspace', async () => {
  const mine = await createSheetFixture(database);
  const theirs = await createSheetFixture(database);
  const { audienceId } = await createAudience(database, theirs.workspaceId);

  await expectRefusal(
    database.insert(audiences).values(newAudience(mine.workspaceId, theirs.sheetId)),
    'audiences_workspace_id_sheet_id_sheets_workspace_id_id_fk',
  );
  await expectRefusal(
    database.insert(audienceTargets).values({
      workspaceId: mine.workspaceId,
      audienceId,
      platform: 'meta',
      externalAccountId: '1',
    }),
    'audience_targets_workspace_id_audience_id_audiences_workspace_i',
  );
});

test('keeps an audience and its workspace when its list is purged', async () => {
  const { workspaceId, sheetId } = await createSheetFixture(database);
  const { audienceId } = await createAudience(database, workspaceId, sheetId);
  await database.delete(waterfallVersions).where(eq(waterfallVersions.sheetId, sheetId));
  await database.delete(sheetRows).where(eq(sheetRows.sheetId, sheetId));

  await database.delete(sheets).where(eq(sheets.id, sheetId));

  expect(await database.select().from(audiences).where(eq(audiences.id, audienceId))).toMatchObject(
    [{ workspaceId, sheetId: null }],
  );
});

test('sends to each ad platform once and never to HubSpot or Slack', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const { audienceId, targetId } = await createAudience(database, workspaceId);
  const target = { workspaceId, audienceId, externalAccountId: '5001' };

  await expectRefusal(
    database.insert(audienceTargets).values({ ...target, platform: 'linkedin' }),
    'audience_targets_one',
  );
  await expectRefusal(
    database.insert(audienceTargets).values({ ...target, platform: 'slack' }),
    'audience_targets_platform',
  );
  await expectRefusal(
    database
      .update(audienceTargets)
      .set({ syncedRevision: 2 })
      .where(eq(audienceTargets.id, targetId)),
    'audience_targets_revision',
  );
});

test('runs one sync of a target at a time', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const { targetId } = await createAudience(database, workspaceId);

  const started = await Promise.all(
    Array.from({ length: 10 }, () =>
      database
        .insert(audienceSyncs)
        .values({ targetId, kind: 'first', revision: 1 })
        .onConflictDoNothing()
        .returning({ id: audienceSyncs.id }),
    ),
  );

  expect(started.flat()).toHaveLength(1);
  await expectRefusal(
    database
      .update(audienceSyncs)
      .set({ status: 'failed', finishedAt: new Date() })
      .where(eq(audienceSyncs.targetId, targetId)),
    'audience_syncs_failure',
  );
});

test('remembers what was sent for everybody who may be at the platform', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const { targetId } = await createAudience(database, workspaceId);
  const member = { targetId, memberKey: 'key', identifiers: ['hash'], seenIn: randomUUID() };
  const save = (values: Pick<typeof audienceMembers.$inferInsert, 'state' | 'sentDetails'>) =>
    database.insert(audienceMembers).values({ ...member, ...values });

  await expectRefusal(save({ state: 'sent' }), 'audience_members_sent');
  await expectRefusal(save({ state: 'pending_remove' }), 'audience_members_sent');
  await save({ state: 'sent', sentDetails: 'ciphertext' });
  await expectRefusal(save({ state: 'pending_add' }), 'audience_members_targetId_memberKey_unique');
});

test('keeps the answers that somebody confirmed with the permission', async () => {
  const { sheetId, workspaceId } = await createSheetFixture(database);
  const { audienceId } = await createAudience(database, workspaceId, sheetId);
  const permission = {
    ...{ workspaceId, audienceId, audienceName: 'Buyers', wording: 'They agreed' },
    ...{ platforms: ['meta' as const], matchedBy: ['email'] },
    ...{ givenBy: 'user_1', givenByName: 'Ada' },
  };

  const given = await database
    .insert(audiencePermissions)
    .values([
      { ...permission, kind: 'agreement', answers: ['Tick box in our plugin', 'At a fair'] },
      { ...permission, kind: 'us_notice' },
    ])
    .returning({ kind: audiencePermissions.kind, answers: audiencePermissions.answers });

  expect(given).toEqual([
    { kind: 'agreement', answers: ['Tick box in our plugin', 'At a fair'] },
    { kind: 'us_notice', answers: [] },
  ]);
});
