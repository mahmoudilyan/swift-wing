import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addAudienceMember,
  beginSync,
  changeAudience,
  createAudience,
  deleteAudience,
  failSync,
  findAudience,
  findListUses,
  finishSync,
  listAudiences,
  listAudienceSyncs,
  pauseAudience,
  removeAudienceMember,
  repeatRemovals,
  requestAudienceSync,
  resumeAudience,
  saveAudienceAnswer,
  saveExternalAudience,
  saveRemoveFailure,
} from '../src/index.ts';
import type { NewAudience } from '../src/index.ts';
import {
  audienceAdditions,
  audiencePermissions,
  audiences,
  audienceSyncs,
  audienceTargets,
  connections,
  notices,
  sheets,
} from '../src/schema/index.ts';
import { newConnection } from './audience-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const at = new Date('2026-08-01T10:00:00Z');
const platformsSetUp = ['linkedin', 'meta', 'google_ads'] as const;
const person = { userId: 'user_1', userName: 'Ines Falk' };

async function createList() {
  const workspaceId = await createWorkspace(database);
  const { sheetId, rowIds } = await createLeadList(database, {
    workspaceId,
    name: 'Freight buyers',
    leads: [{ name: 'Ada Byron', work_email: 'ada@kestrel.example' }, { name: 'Tom Fox' }],
  });
  for (const platform of ['linkedin', 'google_ads'] as const) {
    await database.insert(connections).values({ ...newConnection(workspaceId), platform });
  }
  return { workspaceId, sheetId, rowId: takeFirst(rowIds) };
}

function describeAudience(
  list: { workspaceId: string; sheetId: string },
  change: Partial<NewAudience> = {},
): NewAudience {
  return {
    ...list,
    requestId: randomUUID(),
    name: 'Freight buyers',
    platforms: ['linkedin'],
    match: { name: true, email: true, phone: false },
    hasPermission: true,
    hasGooglePermission: false,
    dailyMinute: 1060,
    nextCheckAt: at,
    person,
    ...change,
  };
}

async function make(
  list: { workspaceId: string; sheetId: string },
  change: Partial<NewAudience> = {},
) {
  const created = await createAudience(database, describeAudience(list, change));
  if (created.status !== 'created') throw new Error(created.status);
  return { audienceId: created.audienceId, targetId: takeFirst(created.targetIds) };
}

async function readState(workspaceId: string, now = at) {
  const [audience] = await listAudiences(database, { workspaceId, platformsSetUp, at: now });
  return audience?.targets.map(({ state }) => state);
}

test('makes one audience for the same request sent ten times at once', async () => {
  const list = await createList();
  const request = describeAudience(list, {
    platforms: ['linkedin', 'google_ads'],
    hasGooglePermission: true,
  });
  const created = await Promise.all(
    Array.from({ length: 10 }, () => createAudience(database, request)),
  );
  expect(created.filter(({ status }) => status === 'created')).toHaveLength(1);
  expect(created.filter(({ status }) => status === 'repeated')).toHaveLength(9);
  const { audienceId } = takeFirst(
    await database
      .select({ audienceId: audiences.id })
      .from(audiences)
      .where(eq(audiences.workspaceId, list.workspaceId)),
  );
  const permissions = await database
    .select()
    .from(audiencePermissions)
    .where(eq(audiencePermissions.audienceId, audienceId));
  expect(permissions.map(({ kind }) => kind).toSorted()).toEqual(['ads_use', 'google_first_party']);
  const permission = permissions.find(({ kind }) => kind === 'ads_use');
  expect(permission).toMatchObject({
    platforms: ['linkedin', 'google_ads'],
    matchedBy: ['name', 'email'],
    givenByName: 'Ines Falk',
  });
  expect(permission?.wording).toContain('We are allowed to use these people');
});

test('stores nothing when a platform is not connected, the name is taken or the list is not there', async () => {
  const list = await createList();
  const other = await createList();
  const refusals = [
    await createAudience(database, describeAudience(list, { platforms: ['linkedin', 'meta'] })),
    await createAudience(
      database,
      describeAudience({ workspaceId: list.workspaceId, sheetId: other.sheetId }),
    ),
  ];
  expect(refusals).toEqual([
    { status: 'refused', problem: { notConnected: 'meta' } },
    { status: 'list_not_found' },
  ]);
  const count = () => database.$count(audiences, eq(audiences.workspaceId, list.workspaceId));
  expect(await count()).toBe(0);

  await make(list);
  expect(
    await createAudience(database, describeAudience(list, { name: 'FREIGHT BUYERS' })),
  ).toEqual({ status: 'refused', problem: 'name_taken' });
  expect(await count()).toBe(1);
  await make(other);
});

test('refuses to sync without the permission for this platform and these ways', async () => {
  const list = await createList();
  const { audienceId, targetId } = await make(list, { platforms: ['google_ads'] });
  const begin = () => beginSync(database, { targetId, platformsSetUp });
  expect(await begin()).toEqual({ status: 'idle' });

  await database.insert(audiencePermissions).values({
    workspaceId: list.workspaceId,
    audienceId,
    audienceName: 'Freight buyers',
    kind: 'google_first_party',
    wording: 'They gave us their details',
    platforms: ['google_ads'],
    matchedBy: ['name', 'email'],
    givenBy: 'user_1',
    givenByName: 'Ada',
  });
  expect(await begin()).toMatchObject({ status: 'sync', kind: 'first' });

  await database.update(audiences).set({ matchesPhone: true }).where(eq(audiences.id, audienceId));
  expect(await begin()).toEqual({ status: 'idle' });
});

test('keeps one running sync and asks for one more after a press during it', async () => {
  const list = await createList();
  const { audienceId, targetId } = await make(list);
  const begin = () => beginSync(database, { targetId, platformsSetUp });
  const starts = await Promise.all([begin(), begin(), begin()]);
  const [first] = starts;
  expect(starts).toEqual([first, first, first]);
  if (first.status !== 'sync') throw new Error('No sync');

  await requestAudienceSync(database, { workspaceId: list.workspaceId, audienceId });
  const finished = { targetId, syncId: first.syncId, at, isSent: false, minimumPeople: 300 };
  expect(await finishSync(database, finished)).toBe(true);
  expect(await finishSync(database, finished)).toBe(false);
  expect(await begin()).toMatchObject({ status: 'sync', kind: 'manual' });
});

test('shows every state in the right order', async () => {
  const list = await createList();
  const { workspaceId, sheetId } = list;
  const { audienceId, targetId } = await make(list);
  expect(await readState(workspaceId)).toEqual(['sending']);

  const start = await beginSync(database, { targetId, platformsSetUp });
  if (start.status !== 'sync') throw new Error(start.status);
  const { syncId } = start;
  await database
    .update(audienceTargets)
    .set({ leadCount: 400, usableCount: 380, waitingSince: at })
    .where(eq(audienceTargets.id, targetId));
  await finishSync(database, { targetId, syncId, at, isSent: true, minimumPeople: 300 });
  expect(await readState(workspaceId)).toEqual(['matching']);
  expect(await readState(workspaceId, new Date(at.getTime() + 72 * 3_600_000))).toEqual([
    'no_answer',
  ]);

  const answer = { targetId, waitingSince: at, matchedCount: 212, isExact: true };
  await saveAudienceAnswer(database, { ...answer, status: 'too_small' });
  expect(await readState(workspaceId)).toEqual(['too_small']);
  expect(await saveAudienceAnswer(database, { ...answer, status: 'ready' })).toBe(false);
  await database
    .update(audienceTargets)
    .set({ status: 'ready' })
    .where(eq(audienceTargets.id, targetId));
  expect(await readState(workspaceId)).toEqual(['up_to_date']);

  await requestAudienceSync(database, { workspaceId, audienceId });
  const next = await beginSync(database, { targetId, platformsSetUp });
  if (next.status !== 'sync') throw new Error(next.status);
  const failed = { targetId, syncId: next.syncId, failure: 'no_permission', at } as const;
  expect(await failSync(database, { ...failed, words: 'Ask its owner.' })).toBe(true);
  expect(await readState(workspaceId)).toEqual(['failed']);
  expect(await beginSync(database, { targetId, platformsSetUp })).toEqual({ status: 'idle' });
  expect(
    await database.select().from(notices).where(eq(notices.workspaceId, workspaceId)),
  ).toMatchObject([
    { subject: 'Freight buyers stopped updating on LinkedIn', path: `/ads/${audienceId}` },
  ]);

  await pauseAudience(database, { workspaceId, audienceId, at });
  expect(await readState(workspaceId)).toEqual(['paused']);
  await database
    .update(connections)
    .set({ status: 'signed_out', signedOutAt: at })
    .where(eq(connections.workspaceId, workspaceId));
  expect(await readState(workspaceId)).toEqual(['signed_out']);
  await database
    .update(connections)
    .set({ status: 'closed', accessToken: null })
    .where(eq(connections.workspaceId, workspaceId));
  expect(await readState(workspaceId)).toEqual(['disconnected']);
  await database.update(sheets).set({ deletedAt: at }).where(eq(sheets.id, sheetId));
  expect(await readState(workspaceId)).toEqual(['list_deleted']);
});

test('pausing keeps the running sync, and resuming asks for a new one', async () => {
  const list = await createList();
  const { workspaceId } = list;
  const { audienceId, targetId } = await make(list);
  const reference = { workspaceId, audienceId };
  const begin = () => beginSync(database, { targetId, platformsSetUp });
  const start = await begin();

  expect(await pauseAudience(database, { ...reference, at })).toBe(true);
  expect(await pauseAudience(database, { ...reference, at })).toBe(true);
  expect(await begin()).toEqual({ status: 'idle' });

  expect(await resumeAudience(database, reference)).toEqual([targetId]);
  expect(await resumeAudience(database, reference)).toEqual([]);
  expect(await begin()).toEqual(start);
});

test('changing the platforms removes one target and makes another', async () => {
  const list = await createList();
  const { audienceId, targetId } = await make(list);
  const change = {
    ...describeAudience(list, { name: 'Buyers', platforms: ['google_ads'] }),
    hasGooglePermission: true,
    audienceId,
    at,
  };
  const changed = await changeAudience(database, change);
  expect(changed).toMatchObject({ status: 'changed', removedTargetIds: [targetId] });
  const { workspaceId } = list;
  expect(
    await findAudience(database, { workspaceId, audienceId, platformsSetUp, at }),
  ).toMatchObject({
    name: 'Buyers',
    targets: [{ platform: 'google_ads', state: 'sending' }],
    withoutEmailCount: 1,
    emailColumnId: null,
    isPaused: false,
  });
  expect(await changeAudience(database, { ...change, platforms: ['meta'] })).toEqual({
    status: 'refused',
    problem: { notConnected: 'meta' },
  });
  expect(await changeAudience(database, { ...change, workspaceId: randomUUID() })).toEqual({
    status: 'not_found',
  });
});

async function makeStuck(list: { workspaceId: string; sheetId: string }) {
  const { audienceId, targetId } = await make(list, {
    platforms: ['linkedin', 'google_ads'],
    hasGooglePermission: true,
  });
  const change = {
    ...describeAudience(list, { platforms: ['google_ads'], hasGooglePermission: true }),
    audienceId,
    at,
  };
  await changeAudience(database, change);
  await saveRemoveFailure(database, { targetId, failure: 'in_use' });
  return { audienceId, change, targetId };
}

test('a platform that kept its audience is taken back instead of getting a second one', async () => {
  const list = await createList();
  const { workspaceId } = list;
  const { audienceId, change, targetId } = await makeStuck(list);
  const read = () => findAudience(database, { workspaceId, audienceId, platformsSetUp, at });
  expect(await read()).toMatchObject({
    targets: [
      { id: targetId, state: 'failed', failure: 'in_use', isRemoved: true },
      { platform: 'google_ads', isRemoved: false },
    ],
  });

  const both = await changeAudience(database, { ...change, platforms: ['linkedin', 'google_ads'] });

  expect(both).toMatchObject({ status: 'changed', removedTargetIds: [] });
  expect(await read()).toMatchObject({
    targets: [
      { id: targetId, state: 'sending', failure: null, isRemoved: false },
      { platform: 'google_ads', isRemoved: false },
    ],
  });
});

test('a platform with another account gets a new audience beside the one it kept', async () => {
  const list = await createList();
  const { audienceId, change, targetId } = await makeStuck(list);
  await database
    .update(connections)
    .set({ externalAccountId: 'another' })
    .where(eq(connections.workspaceId, list.workspaceId));

  await changeAudience(database, { ...change, platforms: ['linkedin', 'google_ads'] });

  const targets = await database
    .select()
    .from(audienceTargets)
    .where(eq(audienceTargets.audienceId, audienceId));
  const linkedin = targets.filter(({ platform }) => platform === 'linkedin');
  expect(linkedin).toHaveLength(2);
  expect(linkedin.find(({ id }) => id === targetId)).toMatchObject({ removeFailure: 'in_use' });
  expect(linkedin.find(({ id }) => id !== targetId)).toMatchObject({
    removedAt: null,
    externalAccountId: 'another',
  });
});

test('a platform that kept its audience is asked again to delete it', async () => {
  const list = await createList();
  const { workspaceId } = list;
  const { audienceId, targetId } = await makeStuck(list);
  const reference = { workspaceId, audienceId, at };

  expect(await repeatRemovals(database, { ...reference, workspaceId: randomUUID() })).toBe(
    undefined,
  );
  expect(await repeatRemovals(database, reference)).toEqual([targetId]);
  expect(await repeatRemovals(database, reference)).toEqual([]);
  expect(await readState(workspaceId)).toEqual(['sending']);
});

test('a deleted audience is gone, and returns when the platform still uses it', async () => {
  const list = await createList();
  const { workspaceId } = list;
  const { audienceId, targetId } = await make(list);
  expect((await findListUses(database, list)).audiences).toHaveLength(1);
  expect(await deleteAudience(database, { workspaceId, audienceId, at })).toEqual([targetId]);
  expect((await findListUses(database, list)).audiences).toEqual([]);
  expect(await readState(workspaceId)).toBeUndefined();

  await saveRemoveFailure(database, { targetId, failure: 'in_use' });
  expect(await listAudiences(database, { workspaceId, platformsSetUp, at })).toMatchObject([
    { targets: [{ state: 'failed', failure: 'in_use' }] },
  ]);
  expect(await deleteAudience(database, { workspaceId, audienceId, at })).toEqual([targetId]);
  expect(await readState(workspaceId)).toBeUndefined();
  await make(list);
});

test('a workflow adds a lead once and takes back only its own addition', async () => {
  const list = await createList();
  const { workspaceId, rowId } = list;
  const { audienceId, targetId } = await make(list);
  const workflowId = randomUUID();
  const addition = { workspaceId, audienceId, rowId, workflowId };
  const add = (change: Partial<typeof addition> = {}) =>
    database.transaction((transaction) =>
      addAudienceMember(transaction, { ...addition, ...change }),
    );
  const take = (change: Partial<typeof addition> = {}) =>
    database.transaction((transaction) =>
      removeAudienceMember(transaction, { ...addition, ...change }),
    );

  expect(await add()).toBe('added');
  expect(await add()).toBe('already_there');
  expect(await add({ workflowId: randomUUID() })).toBe('added');
  expect(await add({ audienceId: randomUUID() })).toBe('audience_deleted');
  const other = await createList();
  expect(await add({ workspaceId: other.workspaceId })).toBe('audience_deleted');
  await expect(add({ rowId: other.rowId })).rejects.toThrow('not in this workspace');
  expect(await take({ workspaceId: other.workspaceId })).toBe(false);
  expect(await take()).toBe(true);
  expect(await take()).toBe(false);
  expect(
    await database.$count(audienceAdditions, eq(audienceAdditions.audienceId, audienceId)),
  ).toBe(1);
  const { requestedRevision, requestedKind } = takeFirst(
    await database.select().from(audienceTargets).where(eq(audienceTargets.id, targetId)),
  );
  expect({ requestedRevision, requestedKind }).toEqual({
    requestedRevision: 4,
    requestedKind: 'first',
  });
});

test('gives the history in pages, only to its own workspace', async () => {
  const list = await createList();
  const { workspaceId } = list;
  const { audienceId, targetId } = await make(list);
  await database.insert(audienceSyncs).values(
    Array.from({ length: 53 }, () => ({
      targetId,
      kind: 'daily' as const,
      revision: 1,
      status: 'finished' as const,
      finishedAt: at,
    })),
  );
  const first = await listAudienceSyncs(database, { workspaceId, audienceId });
  expect(first.syncs).toHaveLength(50);
  const before = first.olderBefore ?? undefined;
  const second = await listAudienceSyncs(database, { workspaceId, audienceId, before });
  expect(second).toMatchObject({ olderBefore: null });
  expect(second.syncs).toHaveLength(3);
  const foreign = await listAudienceSyncs(database, { workspaceId: randomUUID(), audienceId });
  expect(foreign.syncs).toEqual([]);
});

test('hides audiences from every other workspace', async () => {
  const list = await createList();
  const { audienceId } = await make(list);
  const workspaceId = await createWorkspace(database);
  const foreign = { workspaceId, audienceId };
  expect(await findAudience(database, { ...foreign, platformsSetUp, at })).toBeUndefined();
  expect(await listAudiences(database, { workspaceId, platformsSetUp, at })).toEqual([]);
  expect(await pauseAudience(database, { ...foreign, at })).toBe(false);
  expect(await resumeAudience(database, foreign)).toBeUndefined();
  expect(await requestAudienceSync(database, foreign)).toBeUndefined();
  expect(await deleteAudience(database, { ...foreign, at })).toBeUndefined();
});

test('an audience made while its target was reset is not saved', async () => {
  const list = await createList();
  const { targetId } = await make(list);
  const saved = await saveExternalAudience(database, {
    targetId,
    syncId: randomUUID(),
    externalAudienceId: 'segment',
    externalName: 'Buyers',
  });
  expect(saved).toBe(false);
});
