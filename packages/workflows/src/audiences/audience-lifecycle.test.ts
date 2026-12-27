import { connectAccount } from '@swift-wing/connections/testing';
import { deleteAudience, startClosing } from '@swift-wing/database';
import { expect, test } from 'vitest';
import { hash, openAudiences } from '../../tests/open-audiences.ts';
import { cleanAudiences } from './clean-audiences.ts';

const audiences = await openAudiences();
const { access, clock, createSynced, database, fake, query, run, signalWithStart, sync } =
  audiences;

const people = Array.from({ length: 4 }, (_, index) => ({
  name: `Person ${index}`,
  work_email: `person${index}@kestrel.example`,
}));
const hour = 3_600_000;

function findMade(platform: 'linkedin' | 'meta' | 'google_ads', targetId: string) {
  const made = fake.listAudiences(platform).find(({ reference }) => reference.includes(targetId));
  if (made === undefined) {
    throw new Error('There is no such audience');
  }
  return made;
}

async function createFinished(platform: 'linkedin' | 'meta' | 'google_ads' = 'linkedin') {
  const audience = await createSynced({ platform, leads: people });
  await sync(audience.targetId);
  return audience;
}

type Audience = Awaited<ReturnType<typeof createSynced>>;

async function remove({ workspaceId, audienceId, targetId }: Audience) {
  await deleteAudience(database, { workspaceId, audienceId, at: new Date() });
  await run('audienceRemove', targetId);
}

async function close({ workspaceId, connectionId }: Audience) {
  await startClosing(database, { workspaceId, connectionId, at: new Date() });
  await run('connectionClose', connectionId);
}

async function readConnectionRow({ connectionId }: Audience) {
  const [row] = await query(
    'select status, access_token, refresh_token from connections where id = $1',
    [connectionId],
  );
  return row;
}

function closeEveryGoogleSignIn() {
  return query(
    `update connections set status = 'closed', access_token = null, refresh_token = null
     where platform = 'google_ads'`,
  );
}

const wiped = { status: 'closed', access_token: null, refresh_token: null };

function countRequests(method: string, path: RegExp) {
  return fake.requests.filter((request) => request.method === method && path.test(request.path))
    .length;
}

test.each([
  ['linkedin', 280, { matched_count: 4, is_matched_exact: true, status: 'too_small' }],
  ['linkedin', 300, { matched_count: 4, is_matched_exact: true, status: 'ready' }],
] as const)('saves what %s answers for %i people', async (platform, matchedCount, expected) => {
  const audience = await createFinished(platform);
  expect(signalWithStart).toHaveBeenCalledWith(
    'audienceResult',
    expect.objectContaining({ workflowId: `audience-result-${audience.targetId}` }),
  );
  fake.setResult(platform, findMade(platform, audience.targetId).id, {
    status: 'ready',
    matchedCount,
  });

  await run('audienceResult', audience.targetId);

  expect(await audience.readTargetRow()).toMatchObject({ ...expected, waiting_since: null });
});

test('asks more and more seldom, and stops after 72 hours', async () => {
  const audience = await createFinished();
  fake.requests.length = 0;

  await run('audienceResult', audience.targetId);

  const reads = countRequests('GET', /destinations/);
  expect(reads).toBeGreaterThan(70);
  expect(reads).toBeLessThan(90);
  expect(await audience.readTargetRow()).toMatchObject({ status: 'matching' });

  clock.aheadMs = 100 * hour;
  fake.setMatchRate(1);
  await run('audienceResult', audience.targetId);
  expect(await audience.readTargetRow()).toMatchObject({ matched_count: 4, waiting_since: null });
});

test('an audience that expired gets all its people again', async () => {
  const audience = await createFinished();
  fake.setResult('linkedin', findMade('linkedin', audience.targetId).id, { status: 'expired' });
  expect(audience.readPeople()).toEqual([[]]);

  await run('audienceResult', audience.targetId);
  expect(signalWithStart).toHaveBeenCalledWith('audienceSync', expect.anything());
  await sync(audience.targetId);

  expect(audience.readPeople()[0]).toHaveLength(4);
  expect((await audience.listSyncs()).at(-1)).toMatchObject({ kind: 'repair', added_count: 0 });
});

test('an audience the platform refuses says so', async () => {
  const audience = await createFinished();
  fake.setResult('linkedin', findMade('linkedin', audience.targetId).id, { status: 'failed' });

  await run('audienceResult', audience.targetId);

  expect(await audience.readTargetRow()).toMatchObject({ status: 'failed', failure: 'refused' });
});

test.each(['linkedin', 'meta', 'google_ads'] as const)(
  'deleting takes the audience and its people away at %s',
  async (platform) => {
    const audience = await createFinished(platform);

    await remove(audience);
    await run('audienceRemove', audience.targetId);

    expect(audience.readPeople()).toEqual([]);
    expect((await audience.readTargetRow())['gone_at']).toBeInstanceOf(Date);
    expect(
      await query('select id from audience_members where target_id = $1', [audience.targetId]),
    ).toEqual([]);
  },
);

test('never takes away an audience that nobody deleted', async () => {
  const audience = await createFinished();

  await run('audienceRemove', audience.targetId);

  expect(audience.readPeople()[0]).toHaveLength(4);
  expect(await audience.readTargetRow()).toMatchObject({ gone_at: null });
});

test('finds an audience whose making was never confirmed, and deletes it', async () => {
  const audience = await createSynced({ platform: 'meta', leads: people });
  fake.interrupt({
    platform: 'meta',
    path: /customaudiences$/,
    method: 'POST',
    isChangeMade: true,
    answer: { status: 400, body: { error: { code: 200, message: 'No' } } },
  });
  await sync(audience.targetId);
  expect(await audience.readTargetRow()).toMatchObject({ external_audience_id: null });
  expect(audience.readPeople()).toHaveLength(1);

  await remove(audience);

  expect(audience.readPeople()).toEqual([]);
});

test('an audience used by an ad stays, with the reason, until it is deleted again', async () => {
  const audience = await createFinished('meta');
  const { id } = findMade('meta', audience.targetId);
  fake.setInUse('meta', id, true);

  await remove(audience);
  expect(await audience.readTargetRow()).toMatchObject({ remove_failure: 'in_use', gone_at: null });

  fake.setInUse('meta', id, false);
  await remove(audience);
  expect(await audience.readTargetRow()).toMatchObject({ remove_failure: null });
  expect(audience.readPeople()).toEqual([]);
});

test('a deletion without an answer for a day says so', async () => {
  const audience = await createFinished('meta');
  fake.interrupt({
    platform: 'meta',
    path: /^\/v27\.0\/\d+$/,
    method: 'DELETE',
    times: 1000,
    answer: { status: 503 },
  });

  await remove(audience);

  expect(await audience.readTargetRow()).toMatchObject({ remove_failure: 'no_answer' });
});

test('disconnecting takes the sign-in back and wipes it', async () => {
  await closeEveryGoogleSignIn();
  const audience = await createSynced({ platform: 'google_ads', leads: people });
  const before = fake.countSignedIn('google_ads');

  await close(audience);

  expect(await readConnectionRow(audience)).toEqual(wiped);
  expect(fake.countSignedIn('google_ads')).toBeLessThan(before);
});

test('disconnecting wipes the sign-in after a day without an answer', async () => {
  await closeEveryGoogleSignIn();
  const audience = await createSynced({ platform: 'google_ads', leads: people });
  fake.interrupt({ platform: 'google_ads', path: /revoke/, times: 1000, answer: { status: 503 } });

  await close(audience);

  expect(countRequests('POST', /revoke/)).toBeGreaterThan(200);
  expect(await readConnectionRow(audience)).toEqual(wiped);
});

test('a sign-in that another workspace uses is wiped but not taken back', async () => {
  const mine = await createSynced({ platform: 'google_ads', leads: people });
  const other = await createSynced({ platform: 'google_ads', leads: people });

  await close(mine);

  expect(countRequests('POST', /revoke/)).toBe(0);
  expect(await readConnectionRow(mine)).toEqual(wiped);
  await sync(other.targetId);
  expect(other.readPeople()[0]).toHaveLength(4);
});

test('disconnecting in the middle of a sync stops it, and the same account continues it', async () => {
  const audience = await createSynced({ platform: 'linkedin', leads: people });
  const { targetId, workspaceId } = audience;

  await sync(targetId, {
    change: (activities) => ({
      planAudienceSync: async (request) => {
        const plan = await activities.planAudienceSync(request);
        await startClosing(database, {
          workspaceId,
          connectionId: audience.connectionId,
          at: new Date(),
        });
        return plan;
      },
    }),
  });
  expect(audience.readPeople()).toEqual([[]]);

  await connectAccount({ database, access, workspaceId, platform: 'linkedin' });
  await sync(targetId);

  expect(audience.readPeople()).toEqual([people.map((lead) => hash(lead.work_email)).toSorted()]);
});

test('another account gets the audience from the start', async () => {
  const audience = await createFinished();
  await connectAccount({
    database,
    access,
    workspaceId: audience.workspaceId,
    platform: 'linkedin',
    account: { id: '508377102', name: 'Kestrel Robotics North America' },
  });

  await sync(audience.targetId);

  const made = fake
    .listAudiences('linkedin')
    .filter(({ reference }) => reference.includes(audience.targetId));
  expect(made.map(({ accountId, people: sent }) => [accountId, sent.length])).toEqual([
    ['508211946', 4],
    ['508377102', 4],
  ]);
});

test('a deleted workspace leaves no audience and no sign-in behind', async () => {
  const audience = await createFinished('meta');
  await query('update workspaces set deleted_at = now() where id = $1', [audience.workspaceId]);
  clock.aheadMs = hour;

  await cleanAudiences(audiences.openArea().context, audience.workspaceId);

  expect(audience.readPeople()).toEqual([]);
  expect(await readConnectionRow(audience)).toEqual(wiped);
});
