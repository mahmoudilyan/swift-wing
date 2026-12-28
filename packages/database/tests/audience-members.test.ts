import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  beginSync,
  listMembersToRemove,
  planMembers,
  planOptOuts,
  saveAddedMembers,
  saveExternalAudience,
  savePlan,
  saveRemovedMembers,
  startAddingMembers,
} from '../src/index.ts';
import type { PlannedMember } from '../src/index.ts';
import { audienceMembers, audienceSyncs } from '../src/schema/index.ts';
import { createLinkedAudience } from './audience-fixture.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const at = new Date('2026-08-01T10:00:00Z');
const externalAudienceId = 'segment';

function member(memberKey: string, change: Partial<PlannedMember> = {}): PlannedMember {
  return {
    memberKey,
    identifiers: [memberKey],
    details: `v1.key.${memberKey}`,
    detailsHash: `hash of ${memberKey}`,
    ...change,
  };
}

async function openSync() {
  const { targetId } = await createLinkedAudience(database);
  const start = await beginSync(database, { targetId, platformsSetUp: ['linkedin'] });
  if (start.status !== 'sync') throw new Error(start.status);
  const { syncId } = start;
  await saveExternalAudience(database, {
    targetId,
    syncId,
    externalAudienceId,
    externalName: 'Buyers',
  });
  const batch = { targetId, syncId, externalAudienceId, requestId: undefined, at };

  async function plan(members: readonly PlannedMember[], resendBefore: Date | null = null) {
    const planId = randomUUID();
    await planMembers(database, { targetId, planId, members, resendBefore });
    await savePlan(database, {
      targetId,
      syncId,
      planId,
      leadCount: members.length,
      withoutDetailsCount: 0,
      listReadAt: at,
    });
  }

  async function add(refusedKeys: readonly string[] = []) {
    const started = await startAddingMembers(database, { targetId, syncId, limit: 100 });
    const isRefused = ({ details }: { details: string | null }) =>
      refusedKeys.some((key) => details === `v1.key.${key}`);
    await saveAddedMembers(database, {
      ...batch,
      memberIds: started.map(({ id }) => id),
      refusedMemberIds: started.filter(isRefused).map(({ id }) => id),
    });
    return started.length;
  }

  async function remove() {
    const members = await listMembersToRemove(database, { targetId, limit: 100 });
    await saveRemovedMembers(database, { ...batch, memberIds: members.map(({ id }) => id) });
    return members.length;
  }

  async function read() {
    const members = await database
      .select()
      .from(audienceMembers)
      .where(eq(audienceMembers.targetId, targetId))
      .orderBy(asc(audienceMembers.memberKey));
    return members.map(({ memberKey, state }) => [memberKey, state]);
  }

  const readSync = async () =>
    takeFirst(await database.select().from(audienceSyncs).where(eq(audienceSyncs.id, syncId)));

  return { targetId, syncId, batch, plan, add, remove, read, readSync };
}

test('adds new people, keeps the same ones and removes those who left', async () => {
  const sync = await openSync();
  await sync.plan([member('a'), member('b'), member('b'), member('c')]);
  expect(await sync.readSync()).toMatchObject({ plannedCount: 3 });
  expect(await sync.add()).toBe(3);

  await sync.plan([member('a'), member('b', { details: 'v1.key.b2', detailsHash: 'other' })]);
  expect(await sync.read()).toEqual([
    ['a', 'sent'],
    ['b', 'pending_replace'],
    ['c', 'pending_remove'],
  ]);
  expect(await sync.remove()).toBe(2);
  expect(await sync.read()).toEqual([
    ['a', 'sent'],
    ['b', 'pending_add'],
  ]);
  expect(await sync.add()).toBe(1);
  expect(await sync.readSync()).toMatchObject({
    addedCount: 4,
    removedCount: 2,
    refusedCount: 0,
    plannedCount: 6,
  });
});

test('sends nobody again when nothing changed, and old members after the limit', async () => {
  const sync = await openSync();
  await sync.plan([member('a')]);
  await sync.add();

  await sync.plan([member('a')], new Date(at.getTime() - 1));
  expect(await sync.read()).toEqual([['a', 'sent']]);

  await sync.plan([member('a')], new Date(at.getTime() + 1));
  expect(await sync.read()).toEqual([['a', 'pending_add']]);
  await sync.add();
  expect(await sync.readSync()).toMatchObject({ addedCount: 1 });
});

test('a batch saved twice after a crash is counted once', async () => {
  const sync = await openSync();
  await sync.plan([member('a'), member('b')]);
  const first = await startAddingMembers(database, { ...sync, limit: 100 });
  const again = await startAddingMembers(database, { ...sync, limit: 100 });
  expect(again).toHaveLength(first.length);
  const memberIds = first.map(({ id }) => id);

  await saveAddedMembers(database, { ...sync.batch, memberIds, refusedMemberIds: [] });
  await saveAddedMembers(database, { ...sync.batch, memberIds, refusedMemberIds: [] });
  expect(await sync.readSync()).toMatchObject({ addedCount: 2 });
});

test('a person whose addition may have arrived is removed when they leave before the save', async () => {
  const sync = await openSync();
  await sync.plan([member('a')]);
  await startAddingMembers(database, { ...sync, limit: 100 });

  await sync.plan([]);

  expect(await sync.read()).toEqual([['a', 'pending_remove']]);
  await sync.remove();
  expect(await sync.read()).toEqual([]);
  expect(await sync.readSync()).toMatchObject({ addedCount: 0, removedCount: 0 });
});

test('leaves out refused people until their details change', async () => {
  const sync = await openSync();
  await sync.plan([member('a'), member('b')]);
  await sync.add(['b']);
  await sync.plan([member('a'), member('b')]);
  expect(await sync.read()).toEqual([
    ['a', 'sent'],
    ['b', 'refused'],
  ]);

  await sync.plan([member('a'), member('b', { detailsHash: 'other' })]);
  expect(await sync.read()).toContainEqual(['b', 'pending_add']);
  expect(await sync.readSync()).toMatchObject({ addedCount: 1, refusedCount: 1 });
});

test('adds somebody again who shares an identifier with a removed person', async () => {
  const sync = await openSync();
  await sync.plan([
    member('a', { identifiers: ['a', 'phone'] }),
    member('b', { identifiers: ['b', 'phone'] }),
    member('c'),
  ]);
  await sync.add();
  await sync.plan([member('b', { identifiers: ['b', 'phone'] }), member('c')]);
  await sync.remove();
  expect(await sync.read()).toEqual([
    ['b', 'pending_add'],
    ['c', 'sent'],
  ]);
});

test('takes back a removal when the person returns before it happened', async () => {
  const sync = await openSync();
  await sync.plan([member('a')]);
  await sync.add();
  await sync.plan([]);
  await sync.plan([member('a')]);
  expect(await sync.read()).toEqual([['a', 'pending_add']]);
  await sync.add();
  expect(await sync.readSync()).toMatchObject({ addedCount: 1, removedCount: 0 });
});

test('removes only the people who opted out, by any identifier', async () => {
  const sync = await openSync();
  await sync.plan([member('a', { identifiers: ['a', 'old'] }), member('b'), member('c')]);
  await sync.add();
  const planId = randomUUID();
  await planOptOuts(database, { ...sync, planId, identifiers: ['old', 'b', 'unknown'] });
  const members = await listMembersToRemove(database, { ...sync, planId, limit: 100 });
  expect(members).toHaveLength(2);
  expect(await sync.read()).toEqual([
    ['a', 'pending_remove'],
    ['b', 'pending_remove'],
    ['c', 'sent'],
  ]);
});

test('ignores the answer of a batch that belongs to an audience made before', async () => {
  const sync = await openSync();
  await sync.plan([member('a')]);
  const started = await startAddingMembers(database, { ...sync, limit: 100 });
  const saved = await saveAddedMembers(database, {
    ...sync.batch,
    externalAudienceId: 'older',
    memberIds: started.map(({ id }) => id),
    refusedMemberIds: [],
  });
  expect(saved).toBe(false);
  expect(await sync.read()).toEqual([['a', 'pending_add']]);
});
