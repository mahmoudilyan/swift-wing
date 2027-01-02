import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  beginSync,
  failRemovals,
  findAudience,
  finishRemovals,
  requestRemovals,
  saveRemovalPlan,
  startRemovalPlan,
} from '../src/index.ts';
import {
  audienceMembers,
  audienceSyncs,
  audienceTargets,
  audiences,
  connections,
  sheets,
  sheetStats,
  workspaces,
} from '../src/schema/index.ts';
import { createLinkedAudience } from './audience-fixture.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const hour = 3_600_000;
const at = new Date();
const ago = (ms: number) => new Date(at.getTime() - ms);
const platformsSetUp = ['linkedin'] as const;

type Linked = Awaited<ReturnType<typeof createLinkedAudience>>;
type Change = (linked: Linked) => Promise<unknown>;

async function openAudience(hoursAgo: number) {
  const linked = await createLinkedAudience(database);
  const { targetId } = linked;
  await database
    .update(audienceTargets)
    .set({
      externalAudienceId: 'segment',
      listReadAt: ago(hoursAgo * hour),
      requestedRevision: 1,
      syncedRevision: 1,
    })
    .where(eq(audienceTargets.id, targetId));
  await database.insert(audienceMembers).values({
    ...{ targetId, state: 'sent', memberKey: 'a', identifiers: ['a'] },
    ...{
      detailsHash: 'hash',
      seenIn: targetId,
      sentDetails: 'v1.key.a',
      sentAt: ago(hoursAgo * hour),
    },
  });
  return linked;
}

const pause: Change = ({ audienceId }) =>
  database.update(audiences).set({ pausedAt: at }).where(eq(audiences.id, audienceId));
const deleteItsList: Change = ({ sheetId }) =>
  database.update(sheets).set({ deletedAt: at }).where(eq(sheets.id, sheetId));
const setAccount =
  (status: 'closed' | 'signed_out'): Change =>
  ({ workspaceId }) =>
    database
      .update(connections)
      .set({ status, signedOutAt: at, accessToken: null })
      .where(eq(connections.workspaceId, workspaceId));
const signOut = setAccount('signed_out');
const changeTarget =
  (change: Partial<typeof audienceTargets.$inferInsert>): Change =>
  ({ targetId }) =>
    database.update(audienceTargets).set(change).where(eq(audienceTargets.id, targetId));
const plan: Change = ({ targetId }) => startRemovalPlan(database, targetId);
const interrupt: Change = ({ targetId }) =>
  database
    .insert(audienceSyncs)
    .values({ targetId, kind: 'change', revision: 1, planId: crypto.randomUUID() });
const stuck = changeTarget({ removedAt: at, removeFailure: 'in_use' });
const deleteAudience: Change = ({ audienceId }) =>
  database.update(audiences).set({ deletedAt: at }).where(eq(audiences.id, audienceId));
const empty: Change = ({ targetId }) =>
  database.delete(audienceMembers).where(eq(audienceMembers.targetId, targetId));

test.each<[string, number, Change[], boolean]>([
  ['a running audience', 30, [], false],
  ['a paused audience after a day', 23, [pause], true],
  ['a paused audience before that', 22, [pause], false],
  ['a deleted list after a day', 23, [deleteItsList], true],
  ['a paused audience with a plan that did not end', 1, [pause, plan], true],
  ['a paused audience with a sync that did not end', 1, [pause, interrupt], true],
  ['an account that was signed out just now', 1, [signOut], true],
  ['a paused audience of a signed-out account', 1, [pause, signOut], true],
  ['a signed-out account with a plan of today', 1, [signOut, plan], false],
  ['a signed-out account with a plan of yesterday', 23, [signOut, plan], true],
  ['a disconnected account', 30, [pause, setAccount('closed')], false],
  ['an audience without people', 30, [pause, empty], false],
  [
    'an audience that was never made',
    30,
    [pause, changeTarget({ externalAudienceId: null })],
    false,
  ],
  ['an audience that is taken away', 30, [pause, changeTarget({ removedAt: at })], false],
  ['a target that is gone', 30, [pause, stuck, changeTarget({ goneAt: at })], false],
  ['an audience that an ad keeps', 23, [stuck], true],
  ['an audience that an ad keeps, before that', 22, [stuck], false],
  ['a deleted audience that an ad keeps', 23, [stuck, deleteAudience], true],
  ['another platform', 30, [pause, changeTarget({ platform: 'meta' })], false],
  ['a deleted audience', 30, [pause, deleteAudience], false],
  [
    'a deleted workspace',
    30,
    [
      pause,
      ({ workspaceId }) =>
        database.update(workspaces).set({ deletedAt: at }).where(eq(workspaces.id, workspaceId)),
    ],
    false,
  ],
])('checks who has to leave: %s', async (_, hoursAgo, changes, isDue) => {
  const linked = await openAudience(hoursAgo);
  for (const change of changes) {
    await change(linked);
  }
  const { targetId } = linked;

  const due = await requestRemovals(database, { at, platformsSetUp });
  expect(due.includes(targetId)).toBe(isDue);

  if (changes.length > 0) {
    expect(await beginSync(database, { targetId, platformsSetUp, at })).toEqual({
      status: isDue ? 'removals' : 'idle',
    });
  }
});

test.each([
  [0.9, false],
  [1, true],
])('a refused plan waits for an hour, but not for somebody who asks (%s)', async (hours, isDue) => {
  const linked = await openAudience(hours);
  const { targetId } = linked;
  await pause(linked);
  const planId = (await startRemovalPlan(database, targetId)) ?? '';
  await failRemovals(database, { targetId, planId, failure: 'no_permission' });

  const due = await requestRemovals(database, { at, platformsSetUp });

  expect(due.includes(targetId)).toBe(isDue);
  expect(await beginSync(database, { targetId, platformsSetUp, at })).toEqual({
    status: 'removals',
  });
});

test.each([
  ['a changed list after 15 minutes', 15, true],
  ['a changed list before that', 14, false],
])('a signed-out account with %s', async (_, minutes, isDue) => {
  const linked = await openAudience(minutes / 60);
  const { sheetId, targetId } = linked;
  await signOut(linked);
  await plan(linked);
  const read = async () =>
    (await requestRemovals(database, { at, platformsSetUp })).includes(targetId);
  expect(await read()).toBe(false);

  await database.insert(sheetStats).values({ sheetId, leadCount: 1, changedAt: at });

  expect(await read()).toBe(isDue);
});

test('a finished plan clears the reason, and people who are still there give a new one', async () => {
  const linked = await openAudience(1);
  const { targetId } = linked;
  await pause(linked);
  const read = async () => {
    const [target] = await database
      .select()
      .from(audienceTargets)
      .where(eq(audienceTargets.id, targetId));
    return target;
  };
  const planId = (await startRemovalPlan(database, targetId)) ?? '';
  const reference = { targetId, planId };
  await failRemovals(database, { targetId, planId: targetId, failure: 'blocked' });
  expect(await read()).toMatchObject({ status: 'making', failure: null });
  await failRemovals(database, { ...reference, failure: 'blocked' });
  expect(await read()).toMatchObject({ status: 'failed', failure: 'blocked' });

  await saveRemovalPlan(database, { ...reference, leadCount: 0, listReadAt: at });
  await finishRemovals(database, { ...reference, minimumPeople: 300 });
  expect(await read()).toMatchObject({ status: 'failed', failure: 'refused', removalPlanId: null });

  const next = (await startRemovalPlan(database, targetId)) ?? '';
  await empty(linked);
  await finishRemovals(database, { targetId, planId: next, minimumPeople: 300 });
  expect(await read()).toMatchObject({ status: 'too_small', failure: null, matchedCount: 0 });
});

test.each<[string, Change[], { failure: string | null; isConnected: boolean }]>([
  [
    'a deleted list of a connected account',
    [deleteItsList],
    { failure: 'no_permission', isConnected: true },
  ],
  [
    'a deleted list of a signed-out account',
    [deleteItsList, signOut],
    { failure: null, isConnected: false },
  ],
  [
    'a deleted list of a disconnected account',
    [deleteItsList, setAccount('closed')],
    { failure: null, isConnected: false },
  ],
  ['an audience that an ad keeps', [stuck], { failure: 'in_use', isConnected: true }],
  [
    'an audience that an ad keeps in a signed-out account',
    [stuck, signOut],
    { failure: 'in_use', isConnected: false },
  ],
  [
    'an audience that an ad keeps in a disconnected account',
    [stuck, setAccount('closed')],
    { failure: 'in_use', isConnected: false },
  ],
])('says why people are still there: %s', async (_, changes, expected) => {
  const linked = await openAudience(1);
  const { workspaceId, audienceId, targetId } = linked;
  await changeTarget({ status: 'failed', failure: 'no_permission' })(linked);
  await database
    .update(audienceMembers)
    .set({ state: 'pending_remove' })
    .where(eq(audienceMembers.targetId, targetId));
  for (const change of changes) {
    await change(linked);
  }

  const shown = await findAudience(database, { workspaceId, audienceId, platformsSetUp, at });

  expect(shown?.targets).toMatchObject([{ ...expected, leavingCount: 1 }]);
});

test('a sync after a removal plan takes over, so that the plan cannot write any more', async () => {
  const linked = await openAudience(1);
  await plan(linked);

  await beginSync(database, { targetId: linked.targetId, platformsSetUp, at });

  expect(
    await database
      .select({ planId: audienceTargets.removalPlanId })
      .from(audienceTargets)
      .where(eq(audienceTargets.id, linked.targetId)),
  ).toEqual([{ planId: null }]);
});
