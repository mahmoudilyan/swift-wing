import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import type { Transaction } from '../src/create-database.ts';
import {
  findSubscription,
  listDueSubscriptions,
  listMissedSubscriptions,
  listSecrets,
  lockSignalsInOrder,
  purgeMeetingMessages,
  readSubscription,
  replaceSubscription,
  saveSubscription,
  startClosing,
  storeMeetings,
  switchTrackedSignal,
  wipeConnection,
} from '../src/index.ts';
import { checkSubscriptionAgain } from '../src/queries/calendly-subscriptions.ts';
import {
  calendlyMessages,
  calendlySubscriptions,
  connections,
  trackedSignals,
  workflows,
} from '../src/schema/index.ts';
import { connectCalendly, newMeeting, openCalendly, subscribe } from './calendly-fixture.ts';
import { createWorkspace } from './lead-list.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { inMinutes, openSignalWorld, start } from './signal-world.ts';

const database = await openTestDatabase();
const hourMs = 60 * 60_000;

async function listDue(workspaceId: string, at: Date) {
  const due = await listDueSubscriptions(database, { at, limit: 1000 });
  return due.filter((subscription) => subscription.workspaceId === workspaceId);
}

test('an account without a subscription is due, and one that was checked waits', async () => {
  const workspaceId = await createWorkspace(database);
  const connectionId = await connectCalendly(database, workspaceId);
  expect(await listDue(workspaceId, start)).toEqual([
    { workspaceId, connectionId, subscription: null },
  ]);

  const id = await subscribe(database, { workspaceId, connectionId });
  expect(await listDue(workspaceId, start)).toMatchObject([
    { connectionId, subscription: { id, externalId: null } },
  ]);
  await saveSubscription(database, id, {
    ...{ externalId: 'https://api.calendly.test/webhook_subscriptions/1', reads: 'user' },
    ...{ heardUntil: start, nextCheckAt: inMinutes(30) },
  });
  expect(await listDue(workspaceId, inMinutes(29))).toEqual([]);
  expect(await listDue(workspaceId, inMinutes(30))).toHaveLength(1);
});

test('a new subscription takes the place of the old one and remembers what was missed', async () => {
  const workspaceId = await createWorkspace(database);
  const connectionId = await connectCalendly(database, workspaceId);
  const first = await subscribe(database, { workspaceId, connectionId });
  expect(await readSubscription(database, connectionId)).toMatchObject({
    ...{ id: first, signingKey: `sealed for ${first}`, missedSince: null },
  });
  await saveSubscription(database, first, {
    ...{ externalId: 'first', reads: 'organization' },
    ...{ heardUntil: inMinutes(120), missedPage: 'page' },
  });

  const second = await subscribe(database, {
    ...{ workspaceId, connectionId, replacesId: first },
    at: inMinutes(600),
  });
  expect(second).not.toBe(first);
  const missedSince = new Date(inMinutes(120).getTime() - hourMs);
  expect(await readSubscription(database, connectionId)).toMatchObject({
    ...{ id: second, missedSince, missedPage: null, externalId: null },
  });
  expect(await findSubscription(database, first)).toBeUndefined();

  await subscribe(database, {
    ...{ workspaceId, connectionId, replacesId: second },
    at: inMinutes(900),
  });
  expect((await readSubscription(database, connectionId))?.missedSince).toEqual(missedSince);
  const missed = await listMissedSubscriptions(database, { limit: 1000 });
  expect(missed.filter((found) => found.connectionId === connectionId)).toHaveLength(1);
});

test('a subscription that was never made misses nothing from before the connection', async () => {
  const workspaceId = await createWorkspace(database);
  const connectionId = await connectCalendly(database, workspaceId);
  const first = await subscribe(database, { workspaceId, connectionId });
  await subscribe(database, {
    ...{ workspaceId, connectionId, replacesId: first },
    at: inMinutes(30),
  });
  expect((await readSubscription(database, connectionId))?.missedSince).toEqual(start);
});

test('what was missed is read for the last 30 days at most', async () => {
  const workspaceId = await createWorkspace(database);
  const connectionId = await connectCalendly(database, workspaceId);
  const first = await subscribe(database, { workspaceId, connectionId });
  const days = (count: number) => inMinutes(count * 24 * 60);
  await subscribe(database, {
    ...{ workspaceId, connectionId, replacesId: first },
    at: days(90),
  });
  expect((await readSubscription(database, connectionId))?.missedSince).toEqual(days(60));
});

test('only one of two jobs replaces a subscription', async () => {
  const workspaceId = await createWorkspace(database);
  const connectionId = await connectCalendly(database, workspaceId);
  const replace = () =>
    replaceSubscription(database, {
      ...{ workspaceId, connectionId, replacesId: null, at: start },
      seal: () => 'sealed',
    });
  const ids = await Promise.all([replace(), replace(), replace()]);
  expect(ids.filter((id) => id !== undefined)).toHaveLength(1);
});

test('a message is stored once, for the workspace of its subscription', async () => {
  const own = await createWorkspace(database);
  const { connectionId, subscriptionId } = await openCalendly(database, own);
  await openCalendly(database, await createWorkspace(database));
  const meeting = newMeeting();
  const store = (change = {}) =>
    storeMeetings(database, {
      ...{ subscriptionId, at: start },
      meetings: [{ ...meeting, ...change }],
    });
  expect(await Promise.all([store(), store(), store()])).toEqual([true, true, true]);
  expect(await store({ change: 'cancelled' })).toBe(true);

  const stored = await database
    .select()
    .from(calendlyMessages)
    .where(eq(calendlyMessages.inviteeId, meeting.inviteeId));
  expect(stored).toHaveLength(2);
  expect(new Set(stored.map((message) => message.workspaceId))).toEqual(new Set([own]));
  expect(new Set(stored.map((message) => message.connectionId))).toEqual(new Set([connectionId]));
});

test.each([false, true])(
  'a message and a sign-in at the same time wait for each other, with another account: %s',
  async (isOtherAccount) => {
    const workspaceId = await createWorkspace(database);
    const { connectionId, hear, subscriptionId } = await openCalendly(database, workspaceId);
    const { hearing } = await database.transaction(async (transaction) => {
      await transaction
        .update(connections)
        .set({ externalUserName: 'Ada' })
        .where(eq(connections.id, connectionId));
      const work = hear({});
      await waitForLockWaits(database, 1);
      await checkSubscriptionAgain(transaction, { connectionId, isOtherAccount });
      return { hearing: work };
    });
    expect(await hearing).toBe(!isOtherAccount);
    const own = eq(calendlyMessages.connectionId, connectionId);
    expect(await database.$count(calendlyMessages, own)).toBe(isOtherAccount ? 0 : 1);
    expect((await findSubscription(database, subscriptionId)) === undefined).toBe(isOtherAccount);
  },
);

test('disconnecting never waits crosswise with a job that saves signals', async () => {
  const world = await openSignalWorld(database);
  const { workspaceId } = world;
  const { connectionId } = await openCalendly(database, workspaceId);
  const [low = '', high = ''] = [randomUUID(), randomUUID()].toSorted();
  for (const id of [high, low]) {
    await world.track({ kind: 'meeting', change: 'any' }, { id });
  }
  const lock = (transaction: Transaction, id: string) =>
    lockSignalsInOrder(transaction, { signalIds: [id], at: start });

  const { closed } = await database.transaction(async (transaction) => {
    await lock(transaction, low);
    const closing = startClosing(database, { workspaceId, connectionId, at: start });
    closing.catch(() => undefined);
    await waitForLockWaits(database, 1);
    expect(await lock(transaction, high)).toHaveLength(1);
    return { closed: closing };
  });
  expect(await closed).toBe('closing');
});

test('disconnecting switches off the meeting signals, and nothing comes in after it', async () => {
  const world = await openSignalWorld(database);
  const { workspaceId } = world;
  const calendly = await openCalendly(database, workspaceId);
  const { connectionId, subscriptionId } = calendly;
  await calendly.hear({});
  const meetings = await world.track({ kind: 'meeting', change: 'any' });
  await database
    .update(trackedSignals)
    .set({ workflowId: meetings.workflowId })
    .where(eq(trackedSignals.id, meetings.signalId));
  const forms = await world.trackForms();
  expect(await startClosing(database, { workspaceId, connectionId, at: start })).toBe('closing');

  const readSignal = async (id: string) =>
    (await database.select().from(trackedSignals).where(eq(trackedSignals.id, id))).at(0);
  expect((await readSignal(meetings.signalId))?.enabledSince).toBeNull();
  expect((await readSignal(meetings.signalId))?.disabledAt).toBeInstanceOf(Date);
  expect((await readSignal(forms.signalId))?.enabledSince).toBeInstanceOf(Date);
  const running = and(eq(workflows.id, meetings.workflowId));
  expect(await database.select().from(workflows).where(running)).toMatchObject([
    { enabledSince: null },
  ]);
  expect(await findSubscription(database, subscriptionId)).toBeUndefined();
  expect(await calendly.hear({})).toBe(false);
  expect(
    await switchTrackedSignal(database, {
      ...{ workspaceId, signalId: meetings.signalId, enabled: true },
      findProblems: () => [],
    }),
  ).toEqual({ status: 'calendly_missing' });

  expect(await wipeConnection(database, connectionId)).toBe(true);
  const own = eq(calendlyMessages.connectionId, connectionId);
  expect(await database.$count(calendlyMessages, own)).toBe(0);
  expect(await readSubscription(database, connectionId)).toBeUndefined();
});

test('the signing key is found when the key of the server changes', async () => {
  const workspaceId = await createWorkspace(database);
  const { subscriptionId } = await openCalendly(database, workspaceId);
  await database
    .update(calendlySubscriptions)
    .set({ signingKey: 'v1.old.secret' })
    .where(eq(calendlySubscriptions.id, subscriptionId));
  const secrets = await listSecrets(database, {
    ...{ kind: 'calendly_signing', notSealedWith: 'new', after: null, limit: 1000 },
  });
  expect(secrets).toContainEqual({
    ...{ id: subscriptionId, ownerId: subscriptionId, workspaceId, value: 'v1.old.secret' },
  });
});

test('forgets messages that were handled a while ago', async () => {
  const workspaceId = await createWorkspace(database);
  const { connectionId, hear } = await openCalendly(database, workspaceId);
  await hear({}, {});
  const own = eq(calendlyMessages.connectionId, connectionId);
  const [first] = await database.select().from(calendlyMessages).where(own);
  await database
    .update(calendlyMessages)
    .set({
      ...{ handledAt: start, email: null, personName: null, meetingType: null },
      startsAt: null,
    })
    .where(eq(calendlyMessages.id, first?.id ?? ''));
  await purgeMeetingMessages(database, { handledBefore: start });
  expect(await database.$count(calendlyMessages, own)).toBe(2);
  await purgeMeetingMessages(database, { handledBefore: inMinutes(1) });
  expect(await database.$count(calendlyMessages, own)).toBe(1);
});
