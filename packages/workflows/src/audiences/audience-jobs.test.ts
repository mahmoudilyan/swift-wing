import { createConnectionAccess, readConnectionSettings } from '@swift-wing/connections';
import { connectAccount } from '@swift-wing/connections/testing';
import {
  createSignIn,
  deleteAudience,
  offerAccounts,
  pauseAudience,
  startClosing,
} from '@swift-wing/database';
import { expect, test } from 'vitest';
import { openAudiences } from '../../tests/open-audiences.ts';

const audiences = await openAudiences();
const { access, clock, createSynced, createWorkspace, database, fake, job, log, openArea, query } =
  audiences;
const { settings, signalWithStart, sync } = audiences;

const people = Array.from({ length: 3 }, (_, index) => ({
  work_email: `person${index}@kestrel.example`,
}));
const minute = 60_000;
const day = 24 * 60 * minute;

type Audience = Awaited<ReturnType<typeof createSynced>>;

async function createFinished(platform: Audience['platform'] = 'linkedin') {
  const audience = await createSynced({ platform, leads: people });
  await sync(audience.targetId);
  signalWithStart.mockClear();
  return audience;
}

function countSignals(workflowId: string) {
  const calls: unknown[][] = signalWithStart.mock.calls;
  return calls.filter(([, options]) => JSON.stringify(options).includes(workflowId)).length;
}

async function syncAt(aheadMs: number, { targetId }: Audience) {
  clock.aheadMs = aheadMs;
  signalWithStart.mockClear();
  await job('syncAudiences');
  return countSignals(`audience-sync-${targetId}`);
}

function changeListAt({ sheetId }: Audience, aheadMs: number) {
  return query('update sheet_stats set changed_at = $2 where sheet_id = $1', [
    sheetId,
    new Date(Date.now() + aheadMs),
  ]);
}

async function readRevisions({ readTargetRow }: Audience) {
  const row = await readTargetRow();
  return [row['requested_revision'], row['synced_revision']];
}

test('a new audience is synced by the next job when its signal was lost', async () => {
  const audience = await createSynced({ leads: people });
  signalWithStart.mockResolvedValue(false);

  expect(await syncAt(minute, audience)).toBe(1);
  signalWithStart.mockResolvedValue(true);
  expect(await syncAt(2 * minute, audience)).toBe(1);

  await sync(audience.targetId);
  expect(await syncAt(3 * minute, audience)).toBe(0);
});

test('a changed list is sent once it is quiet, 15 minutes after the last sync', async () => {
  const audience = await createFinished();
  await query('update audience_targets set list_read_at = now() where id = $1', [
    audience.targetId,
  ]);
  await changeListAt(audience, 10 * minute);

  expect(await syncAt(12 * minute, audience)).toBe(0);
  expect(await syncAt(16 * minute, audience)).toBe(1);
  expect(await readRevisions(audience)).toEqual([2, 1]);
  expect(await syncAt(17 * minute, audience)).toBe(1);
  expect(await readRevisions(audience)).toEqual([2, 1]);
});

test('a list that never rests is sent 15 minutes after its first change', async () => {
  const audience = await createFinished();
  const revisions = new Set<unknown>();

  for (let ahead = 2; ahead <= 32; ahead += 1) {
    await changeListAt(audience, ahead * minute);
    await syncAt(ahead * minute, audience);
    revisions.add((await readRevisions(audience))[0]);
  }

  expect([...revisions]).toEqual([1, 2]);
});

test('the daily check runs once after days of standing still, at the same time of day', async () => {
  const audience = await createFinished();
  const readNext = async () => {
    const [row] = await query<{ next: Date }>(
      'select next_check_at as next from audiences where id = $1',
      [audience.audienceId],
    );
    return row?.next.getTime() ?? 0;
  };
  const before = await readNext();
  clock.aheadMs = 4 * day;

  await job('syncAudiences');
  await job('syncAudiences');

  const after = await readNext();
  expect(await readRevisions(audience)).toEqual([2, 1]);
  expect(await audience.readTargetRow()).toMatchObject({ requested_kind: 'daily' });
  expect(after).toBeGreaterThan(Date.now() + 4 * day);
  expect((after - before) % day).toBe(0);
});

test('a paused audience is left alone until somebody asks not to be contacted', async () => {
  const audience = await createFinished();
  const { audienceId, workspaceId } = audience;
  await pauseAudience(database, { workspaceId, audienceId, at: new Date() });
  await query(
    "update audience_targets set list_read_at = now() - interval '1 hour' where id = $1",
    [audience.targetId],
  );
  await changeListAt(audience, 0);

  expect(await syncAt(0, audience)).toBe(0);
  await audience.optOut('person1@kestrel.example');

  expect(await syncAt(minute, audience)).toBe(1);
  await sync(audience.targetId);
  expect(audience.readPeople()[0]).toHaveLength(2);
});

test('nothing starts for a deleted workspace, a deleted list or a lost account', async () => {
  const [inWorkspace, inList, lost] = [
    await createSynced({ leads: people }),
    await createSynced({ leads: people }),
    await createSynced({ leads: people }),
  ];
  await query('update workspaces set deleted_at = now() where id = $1', [inWorkspace.workspaceId]);
  await query('update sheets set deleted_at = now() where id = $1', [inList.sheetId]);
  await startClosing(database, { ...lost, at: new Date() });

  for (const audience of [inWorkspace, inList, lost]) {
    expect(await syncAt(2 * day, audience)).toBe(0);
  }
});

test('answers, deletions and disconnections whose signal was lost are followed up', async () => {
  const waiting = await createFinished();
  const removed = await createFinished('meta');
  const closing = await createSynced({ leads: people });
  await deleteAudience(database, { ...removed, at: new Date() });
  await startClosing(database, { ...closing, at: new Date() });

  for (let ahead = 0; ahead < 60; ahead += 1) {
    clock.aheadMs = ahead * minute;
    await job('followAudiences');
  }

  expect(countSignals(`audience-result-${waiting.targetId}`)).toBe(1);
  expect(countSignals(`audience-remove-${removed.targetId}`)).toBeGreaterThan(1);
  expect(countSignals(`connection-close-${closing.connectionId}`)).toBeGreaterThan(1);
});

async function readStatus(connectionId: string) {
  const [row] = await query<{ status: string }>('select status from connections where id = $1', [
    connectionId,
  ]);
  return row?.status;
}

test('a sign-in that reached its end is signed out, with one notice', async () => {
  const audience = await createFinished();
  clock.aheadMs = 61 * day;

  await job('keepConnections');
  await job('keepConnections');

  expect(await readStatus(audience.connectionId)).toBe('signed_out');
  expect(
    await query("select subject from notices where workspace_id = $1 and key like 'signed-out:%'", [
      audience.workspaceId,
    ]),
  ).toEqual([{ subject: 'LinkedIn signed you out' }]);
});

test('an account nobody chose is given back and wiped', async () => {
  const workspaceId = await createWorkspace();
  const connectionId = await connectAccount({ database, access, workspaceId, platform: 'meta' });
  await query(
    `update connections set status = 'closed', access_token = null, refresh_token = null
     where platform = 'meta'`,
  );
  const [stored] = await query<{ user: string }>(
    'select external_user_id as "user" from connections where id = $1',
    [connectionId],
  );
  const at = new Date();
  const signInId =
    (await createSignIn(database, {
      workspaceId,
      userId: 'user_ada',
      platform: 'meta',
      stateHash: `state-${workspaceId}`,
      returnTo: '/ads',
      at,
      expiresAt: at,
      sealVerifier: () => null,
    })) ?? '';
  await query("update connection_sign_ins set status = 'exchanging' where id = $1", [signInId]);
  const secret = fake.listSecrets().findLast((value) => value.startsWith('meta-access-')) ?? '';
  await offerAccounts(database, {
    signInId,
    person: { id: stored?.user ?? '', name: 'Ines Falk' },
    tokens: {
      ...access.sealTokens(
        { accessToken: secret, refreshToken: undefined },
        { workspaceId, recordId: signInId },
      ),
      scopes: [],
      accessTokenExpiresAt: undefined,
      signInEndsAt: undefined,
    },
    expiresAt: new Date(at.getTime() + 30 * minute),
  });

  await job('keepConnections');
  expect(fake.countSignedIn('meta')).toBeGreaterThan(0);
  clock.aheadMs = 31 * minute;
  await job('keepConnections');

  expect(fake.countSignedIn('meta')).toBe(0);
  expect(
    await query('select status, access_token from connection_sign_ins where id = $1', [signInId]),
  ).toEqual([{ status: 'failed', access_token: null }]);
});

test('the daily check notices a lost sign-in and leaves the others alone', async () => {
  const lost = await createWorkspace();
  const kept = await createWorkspace();
  const lostId = await connectAccount({ database, access, workspaceId: lost, platform: 'slack' });
  fake.signOut('slack');
  const keptId = await connectAccount({ database, access, workspaceId: kept, platform: 'hubspot' });

  await job('checkConnections');

  expect([await readStatus(lostId), await readStatus(keptId)]).toEqual(['signed_out', 'connected']);
});

test('old records go, and an audience the platform still uses stays', async () => {
  const [gone, stuck] = [await createFinished('meta'), await createFinished('meta')];
  for (const audience of [gone, stuck]) {
    await deleteAudience(database, { ...audience, at: new Date() });
  }
  await query('update audience_targets set gone_at = now() where id = $1', [gone.targetId]);
  await query("update audience_targets set remove_failure = 'in_use' where id = $1", [
    stuck.targetId,
  ]);
  const readAudienceIds = async () => {
    const rows = await query<{ id: string }>(
      'select id from audiences where id = any($1::uuid[])',
      [[gone.audienceId, stuck.audienceId]],
    );
    return rows.map(({ id }) => id);
  };

  clock.aheadMs = 29 * day;
  await job('purgeAudienceRecords');
  expect(await readAudienceIds()).toHaveLength(2);
  clock.aheadMs = 31 * day;
  await job('purgeAudienceRecords');
  expect(await readAudienceIds()).toEqual([stuck.audienceId]);

  expect(await stuck.listSyncs()).toHaveLength(1);
  clock.aheadMs = 366 * day;
  await job('purgeAudienceRecords');
  expect(await stuck.listSyncs()).toEqual([]);
  expect(await query('select id from connection_sign_ins')).toEqual([]);
});

test('after changing the key everything is sealed again, and the old key can go', async () => {
  const audience = await createFinished('google_ads');
  const newKey = { ...settings, CONNECTION_KEY: Buffer.alloc(32, 9).toString('base64') };
  const both = { ...newKey, CONNECTION_KEY_PREVIOUS: settings.CONNECTION_KEY };

  await openArea(both).job('rewriteOldCiphertexts');

  expect(log).toHaveBeenCalledWith('info', 'Checked which key the stored secrets use', {
    remaining: 0,
  });
  const { withAccessToken } = createConnectionAccess({
    database,
    settings: readConnectionSettings(newKey),
    log,
  });
  await expect(
    withAccessToken(audience.connectionId, ({ accessToken }) => Promise.resolve(accessToken)),
  ).resolves.toMatch(/^google_ads-access-/);
  await audience.leads.setDeleted(0, true);
  await audience.request();
  await sync(audience.targetId, { environment: newKey });
  expect(audience.readPeople()[0]).toHaveLength(2);
});
