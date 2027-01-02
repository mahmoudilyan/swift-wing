import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  beginSync,
  finishRemovals,
  hasMembersToAdd,
  keepMembers,
  listMembersToRemove,
  listSentMembers,
  planMembers,
  saveAddedMembers,
  saveExternalAudience,
  savePlan,
  saveRemovalPlan,
  saveRemovedMembers,
  startAddingMembers,
  startPlan,
  startRemovalPlan,
} from '../src/index.ts';
import type { PlannedMember } from '../src/index.ts';
import { resendMembers } from '../src/queries/audience-members.ts';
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
    consentHash: null,
    ...change,
  };
}

async function openSync() {
  const { targetId } = await createLinkedAudience(database);
  const start = await beginSync(database, { targetId, platformsSetUp: ['linkedin'], at });
  if (start.status !== 'sync') throw new Error(start.status);
  const { syncId } = start;
  await saveExternalAudience(database, {
    targetId,
    syncId,
    externalAudienceId,
    externalName: 'Buyers',
  });
  const batch = { targetId, syncId, externalAudienceId, requestId: undefined, at };

  async function startAgain() {
    const planId = await startPlan(database, { targetId, syncId });
    if (planId === undefined) throw new Error('The sync is not running');
    return planId;
  }

  const save = (planId: string, leadCount: number) =>
    savePlan(database, {
      ...{ targetId, syncId, planId, leadCount, leftOut: [], tickNeeds: [], listReadAt: at },
    });

  async function plan(members: readonly PlannedMember[], resendBefore: Date | null = null) {
    const planId = await startAgain();
    await planMembers(database, { targetId, syncId, planId, members, resendBefore });
    await save(planId, members.length);
  }

  async function keep(keys: readonly string[]) {
    const planId = await startAgain();
    const sent = await listSentMembers(database, {
      ...{ targetId, syncId, planId },
      after: null,
      limit: 100,
    });
    const kept = sent
      .filter(({ identifiers }) => keys.some((key) => identifiers.includes(key)))
      .map(({ id, sentDetails }) => {
        const [, , memberKey = '', consentHash = null] = sentDetails?.split('.') ?? [];
        return { id, detailsHash: `hash of ${memberKey}`, consentHash };
      });
    await keepMembers(database, { targetId, syncId, planId, members: kept });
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

  async function remove(refusedKeys: readonly string[] = [], roundId = syncId) {
    const members = await listMembersToRemove(database, { targetId, syncId: roundId, limit: 100 });
    const isRefused = ({ identifiers }: { identifiers: readonly string[] }) =>
      refusedKeys.some((key) => identifiers.includes(key));
    await saveRemovedMembers(database, {
      ...batch,
      roundId,
      memberIds: members.map(({ id }) => id),
      refusedMemberIds: members.filter(isRefused).map(({ id }) => id),
    });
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

  return { targetId, syncId, batch, startAgain, plan, save, keep, add, remove, read, readSync };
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

test('a removal plan takes out whoever it does not keep, and adds nobody', async () => {
  const sync = await openSync();
  const { syncId, targetId } = sync;
  await sync.plan(['a', 'b', 'refused', 'unsure', 'new'].map((key) => member(key)));
  await sync.add(['refused']);
  await database
    .update(audienceMembers)
    .set({ state: 'pending_add', sentAt: null })
    .where(eq(audienceMembers.memberKey, 'unsure'));
  await database
    .update(audienceMembers)
    .set({ state: 'pending_add', sentAt: null, sentDetails: null })
    .where(eq(audienceMembers.memberKey, 'new'));

  const planId = await startRemovalPlan(database, targetId);
  if (planId === undefined) throw new Error('The target is gone');
  const plan = { targetId, planId };
  const sent = await listSentMembers(database, {
    ...{ ...plan, syncId: null },
    after: null,
    limit: 100,
  });
  const keysOf = (members: readonly { identifiers: readonly string[] }[]) =>
    members.flatMap(({ identifiers }) => identifiers).toSorted();
  expect(keysOf(sent)).toEqual(['a', 'b', 'unsure']);
  const kept = sent
    .filter(({ identifiers }) => !identifiers.includes('b'))
    .map(({ id }) => ({ id, detailsHash: null, consentHash: null }));
  expect(await keepMembers(database, { ...plan, syncId: null, members: kept })).toBe(true);
  expect(await saveRemovalPlan(database, { ...plan, leadCount: 3, listReadAt: at })).toBe(true);

  expect(await sync.read()).toEqual([
    ['a', 'sent'],
    ['b', 'pending_remove'],
    ['unsure', 'pending_add'],
  ]);
  const leaving = { targetId, removalPlanId: planId, limit: 100 };
  const members = await listMembersToRemove(database, leaving);
  expect(keysOf(members)).toEqual(['b']);
  await saveRemovedMembers(database, {
    ...{ ...sync.batch, syncId: null, roundId: planId },
    memberIds: members.map(({ id }) => id),
    refusedMemberIds: members.map(({ id }) => id),
  });
  expect(await listMembersToRemove(database, leaving)).toEqual([]);
  expect(await sync.read()).toContainEqual(['b', 'pending_remove']);
  expect(await listMembersToRemove(database, { targetId, syncId, limit: 100 })).toHaveLength(1);
});

test('only the newest removal plan writes, and a sync that was planning stops', async () => {
  const sync = await openSync();
  const { syncId, targetId } = sync;
  await sync.plan([member('a')]);
  await sync.add();
  const oldSyncPlan = await sync.startAgain();

  const [first = '', second = ''] = [
    await startRemovalPlan(database, targetId),
    await startRemovalPlan(database, targetId),
  ];

  const late = { targetId, members: [], leadCount: 0, listReadAt: at };
  const minimumPeople = undefined;
  expect(await keepMembers(database, { ...late, syncId: null, planId: first })).toBe(false);
  expect(await saveRemovalPlan(database, { ...late, planId: first })).toBe(false);
  expect(await keepMembers(database, { ...late, syncId, planId: oldSyncPlan })).toBe(false);
  expect(await sync.save(oldSyncPlan, 0)).toBe(false);
  expect(await sync.read()).toEqual([['a', 'sent']]);

  await finishRemovals(database, { targetId, minimumPeople, planId: first });
  expect(await saveRemovalPlan(database, { ...late, planId: second })).toBe(true);
  expect(await sync.read()).toEqual([['a', 'pending_remove']]);
  await finishRemovals(database, { targetId, minimumPeople, planId: second });
  expect(await saveRemovalPlan(database, { ...late, planId: second })).toBe(false);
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
  expect(await sync.read()).toEqual([['b', 'pending_add']]);
});

test('takes what was really sent to a kept person for the truth, not what was planned', async () => {
  const sync = await openSync();
  const dated = (day: string | null) => {
    const details = `v1.key.a${day === null ? '' : `.${day}`}`;
    return [member('a', { details, consentHash: day })];
  };
  await sync.plan(dated('3 April'));
  await sync.add();
  await sync.plan(dated('4 May'));
  expect(await sync.read()).toEqual([['a', 'pending_add']]);
  await sync.keep(['a']);
  expect(await sync.read()).toEqual([['a', 'sent']]);

  for (const day of ['5 June', '3 April']) {
    await sync.plan(dated(day));
    expect(await sync.read()).toEqual([['a', 'pending_add']]);
    await sync.keep(['a']);
  }
  await sync.plan(dated(null));
  expect(await sync.read()).toEqual([['a', 'pending_replace']]);
  await sync.keep(['a']);
  await sync.plan([member('a', { detailsHash: 'other' })]);
  expect(await sync.read()).toEqual([['a', 'pending_replace']]);
});

test('a kept person who was to be sent again is sent again later, and is never removed', async () => {
  const sync = await openSync();
  await sync.plan([member('a')]);
  await sync.add();
  await database.transaction((transaction) => resendMembers(transaction, sync.targetId));
  await sync.keep(['a']);
  await sync.keep(['a']);

  await sync.plan([member('a')]);
  expect(await sync.read()).toEqual([['a', 'pending_add']]);
  await sync.add();
  await sync.plan([member('a')]);
  expect(await sync.read()).toEqual([['a', 'sent']]);
});

test('a plan that starts again forgets whom it had planned, and only the newest one writes', async () => {
  const sync = await openSync();
  const { targetId, syncId } = sync;
  await sync.plan([member('a'), member('b')]);
  await sync.add();
  const planPage = (planId: string, members: readonly PlannedMember[]) =>
    planMembers(database, { targetId, syncId, planId, members, resendBefore: null });
  const first = await sync.startAgain();
  expect(await planPage(first, [member('a'), member('new')])).toBe(true);

  const second = await sync.startAgain();
  expect(await planPage(second, [member('b')])).toBe(true);
  const sent = await listSentMembers(database, {
    ...{ targetId, syncId, planId: second, after: null, limit: 1 },
  });
  const members = sent.map(({ id }) => ({ id, detailsHash: 'hash of a', consentHash: null }));
  const keepBy = { targetId, syncId, planId: first, members };
  expect(await planPage(first, [member('late')])).toBe(false);
  expect(await keepMembers(database, keepBy)).toBe(false);
  expect(await sync.save(first, 1)).toBe(false);
  expect(await sync.save(second, 1)).toBe(true);

  expect(await sync.read()).toEqual([
    ['a', 'pending_remove'],
    ['b', 'sent'],
  ]);
});

test('a sync that ended starts no plan', async () => {
  const { targetId, syncId } = await openSync();
  await database
    .update(audienceSyncs)
    .set({ status: 'finished', finishedAt: at })
    .where(eq(audienceSyncs.id, syncId));
  expect(await startPlan(database, { targetId, syncId })).toBeUndefined();
});

test('a new agreement is added to what was sent, and a lost one replaces it', async () => {
  const sync = await openSync();
  const withConsent = (consentHash: string | null) => [member('a', { consentHash })];
  await sync.plan(withConsent(null));
  await sync.add();

  await sync.plan(withConsent('3 April'));
  expect(await sync.read()).toEqual([['a', 'pending_add']]);
  await sync.add();
  await sync.plan(withConsent('3 April'));
  expect(await sync.read()).toEqual([['a', 'sent']]);
  await sync.plan(withConsent('4 May'));
  expect(await sync.read()).toEqual([['a', 'pending_add']]);
  expect(await sync.readSync()).toMatchObject({ plannedCount: 1, addedCount: 1 });

  await sync.plan(withConsent(null));
  expect(await sync.read()).toEqual([['a', 'pending_replace']]);
});

test('somebody who was not taken out stays on record for the next sync', async () => {
  const sync = await openSync();
  await sync.plan([member('a'), member('b'), member('c')]);
  await sync.add();
  await sync.plan([member('c', { detailsHash: 'other' })]);

  expect(await sync.remove(['a', 'c'])).toBe(3);
  expect(await sync.remove()).toBe(0);
  const left = [
    ['a', 'pending_remove'],
    ['c', 'pending_replace'],
  ];
  expect(await sync.read()).toEqual(left);
  expect(await sync.readSync()).toMatchObject({ removedCount: 1, notRemovedCount: 2 });

  await sync.plan([member('c', { detailsHash: 'other' })]);
  expect(await sync.read()).toEqual(left);
  expect(await sync.remove()).toBe(0);
  expect(await sync.remove([], randomUUID())).toBe(2);
  expect(await sync.read()).toEqual([['c', 'pending_add']]);
});

test('stores who was left out, as groups and as one number', async () => {
  const { targetId, syncId, startAgain, readSync } = await openSync();
  const counted = { needed: 1822, leftOut: 1822, kept: 0, otherAnswers: 0, otherKept: 0 };
  const tickNeeds = [{ kind: 'us_notice' as const, ...counted }];
  const leftOut = [
    { country: 'SA', reason: 'closed' as const, count: 1702 },
    { country: null, reason: 'no_agreement' as const, count: 120 },
  ];
  await savePlan(database, {
    ...{ targetId, syncId, planId: await startAgain(), leadCount: 1822, leftOut, listReadAt: at },
    tickNeeds,
  });
  expect(await readSync()).toMatchObject({ leftOutCount: 1822 });
  const [target] = await database
    .select()
    .from(audienceTargets)
    .where(eq(audienceTargets.id, targetId));
  expect(target).toMatchObject({ leadCount: 1822, usableCount: 0, leftOut, tickNeeds });
});
