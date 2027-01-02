import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  beginSync,
  hasMembersToAdd,
  keepMembers,
  listMembersToRemove,
  listSentMembers,
  planMembers,
  planOptOuts,
  saveAddedMembers,
  saveExternalAudience,
  savePlan,
  saveRemovedMembers,
  startAddingMembers,
  startPlan,
} from '../src/index.ts';
import type { PlannedMember } from '../src/index.ts';
import { audienceMembers, audienceSyncs, audienceTargets } from '../src/schema/index.ts';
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

  const save = (planId: string, leadCount: number) =>
    savePlan(database, { targetId, syncId, planId, leadCount, leftOut: [], listReadAt: at });

  async function plan(members: readonly PlannedMember[], resendBefore: Date | null = null) {
    const planId = randomUUID();
    await planMembers(database, { targetId, planId, members, resendBefore });
    await save(planId, members.length);
  }

  async function keep(keys: readonly string[]) {
    const planId = randomUUID();
    const sent = await listSentMembers(database, { targetId, planId, after: null, limit: 100 });
    const memberIds = sent
      .filter(({ identifiers }) => keys.some((key) => identifiers.includes(key)))
      .map(({ id }) => id);
    await keepMembers(database, { targetId, planId, memberIds });
    await save(planId, keys.length);
    return sent.length;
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

  return { targetId, syncId, batch, plan, save, keep, add, remove, read, readSync };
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

test('keeps somebody who was sent as they are, and adds or changes nothing for them', async () => {
  const sync = await openSync();
  await sync.plan([member('a'), member('b'), member('c')]);
  await sync.add(['c']);
  await sync.plan([member('a'), member('b', { detailsHash: 'other' }), member('c'), member('d')]);

  expect(await sync.keep(['a', 'b', 'c', 'd'])).toBe(2);

  expect(await sync.read()).toEqual([
    ['a', 'sent'],
    ['b', 'sent'],
  ]);
  expect(await hasMembersToAdd(database, sync.targetId)).toBe(false);
  expect(await sync.add()).toBe(0);
  expect(await sync.remove()).toBe(0);

  await sync.plan([member('a'), member('b', { detailsHash: 'other' })]);
  expect(await sync.read()).toEqual([
    ['a', 'sent'],
    ['b', 'pending_replace'],
  ]);
  expect(await hasMembersToAdd(database, sync.targetId)).toBe(true);
});

test('does not send a kept person again when somebody with the same phone leaves', async () => {
  const sync = await openSync();
  const withPhone = (key: string) => member(key, { identifiers: [key, 'phone'] });
  await sync.plan([withPhone('a'), withPhone('b')]);
  await sync.add();

  await sync.keep(['b']);
  await sync.remove();
  expect(await sync.read()).toEqual([['b', 'sent']]);
  expect(await sync.add()).toBe(0);

  await sync.plan([withPhone('b')]);
  expect(await sync.read()).toEqual([['b', 'pending_replace']]);
});

test('a plan that starts again forgets whom it had planned', async () => {
  const sync = await openSync();
  const { targetId } = sync;
  await sync.plan([member('a'), member('b')]);
  await sync.add();
  const planId = randomUUID();
  const planPage = (members: readonly PlannedMember[]) =>
    planMembers(database, { targetId, planId, members, resendBefore: null });
  await startPlan(database, { targetId, planId });
  await planPage([member('a'), member('new')]);

  await startPlan(database, { targetId, planId });
  await planPage([member('b')]);
  await sync.save(planId, 1);

  expect(await sync.read()).toEqual([
    ['a', 'pending_remove'],
    ['b', 'sent'],
  ]);
});

test('stores who was left out, as groups and as one number', async () => {
  const { targetId, syncId, readSync } = await openSync();
  const leftOut = [
    { country: 'SA', reason: 'closed' as const, count: 1702 },
    { country: null, reason: 'no_agreement' as const, count: 120 },
  ];
  await savePlan(database, {
    ...{ targetId, syncId, planId: randomUUID(), leadCount: 1822, leftOut, listReadAt: at },
  });
  expect(await readSync()).toMatchObject({ leftOutCount: 1822 });
  const [target] = await database
    .select()
    .from(audienceTargets)
    .where(eq(audienceTargets.id, targetId));
  expect(target).toMatchObject({ leadCount: 1822, usableCount: 0, leftOut });
});
