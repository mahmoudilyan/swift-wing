import { randomUUID } from 'node:crypto';
import { readCalendlyMessage } from '@swift-wing/connections';
import { connectAccount } from '@swift-wing/connections/testing';
import {
  createTrackedSignal,
  readSignalFeed,
  readSubscription,
  startClosing,
  storeMeetings,
} from '@swift-wing/database';
import { expect, test } from 'vitest';
import { openAudiences } from '../../tests/open-audiences.ts';
import { importList } from '../../tests/open-lists.ts';
import { createSignalsActivities } from '../areas/signals-activities.ts';
import { cleanAudiences } from '../audiences/clean-audiences.ts';

const audiences = await openAudiences();
const { access, clock, createWorkspace, database, fake, log, openArea, query, run, settings } =
  audiences;
const { calendly } = fake;
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

function openJobs(environment?: NodeJS.ProcessEnv) {
  const { maintenance = {}, purge = {} } = createSignalsActivities(openArea(environment).context);
  return async (...names: string[]) => {
    for (const name of names) {
      await (maintenance[name] ?? purge[name])?.();
    }
  };
}

const runJobs = openJobs();
const everyMinute = ['keepCalendly', 'readMissedMeetings', 'recordMeetings'];

async function connect() {
  const workspaceId = await createWorkspace();
  const connectionId = await connectAccount({
    ...{ database, access, workspaceId, platform: 'calendly' },
  });
  const sheetId = await importList(database, { workspaceId, fields: ['name'], rows: [] });
  const created = await createTrackedSignal(database, {
    ...{ workspaceId, userId: 'user_1', findProblems: () => [] },
    signal: {
      ...{ requestId: randomUUID(), name: 'Meetings', sheetId, actions: [] },
      ...{
        restDays: 0,
        mostPerDay: 50,
        monthlyLimitMicros: null,
        leaveOutSheetIds: [],
        leaveOutCustomers: false,
      },
      settings: { kind: 'meeting', change: 'any' },
    },
  });
  expect(created.status).toBe('created');
  return {
    ...{ workspaceId, connectionId },
    read: () => readSubscription(database, connectionId),
    listHits: async () => {
      const { hits } = await readSignalFeed(database, {
        ...{ workspaceId, userId: 'user_1', search: '', filters: [] },
        ...{ limit: 50, offset: 0, at: access.now() },
      });
      return hits.map(({ facts, person }) => [
        person?.email,
        facts.kind === 'meeting' ? facts.change : undefined,
      ]);
    },
  };
}

type Connected = Awaited<ReturnType<typeof connect>>;

async function requireSubscription({ read }: Connected) {
  const found = await read();
  if (found === undefined) {
    throw new Error('There is no subscription');
  }
  return found;
}

async function findAtCalendly(connected: Connected) {
  const { externalId } = await requireSubscription(connected);
  const found = calendly.listSubscriptions().find(({ id }) => id === externalId);
  if (found === undefined) {
    throw new Error('Calendly does not know it');
  }
  return found;
}

function readSignalStates({ workspaceId }: Connected) {
  return query<{ enabled: boolean }>(
    'select enabled_since is not null as enabled from tracked_signals where workspace_id = $1',
    [workspaceId],
  );
}

test('asks Calendly for its messages with a key of its own, sealed like the tokens', async () => {
  const [mine, other] = [await connect(), await connect()];
  await runJobs(...everyMinute);

  const [subscription, made] = [await requireSubscription(mine), await findAtCalendly(mine)];
  expect(subscription).toMatchObject({ reads: 'organization', missedSince: null, refusedAt: null });
  expect(made.url).toBe(`http://localhost:5173/webhooks/calendly/${subscription.id}`);
  const place = {
    ...{ workspaceId: mine.workspaceId, recordId: subscription.id, column: 'signing_key' },
  };
  expect(access.vault?.open(subscription.signingKey, place)).toBe(made.signing_key);
  expect((await findAtCalendly(other)).signing_key).not.toBe(made.signing_key);

  fake.requests.length = 0;
  await runJobs(...everyMinute);
  expect(fake.requests).toEqual([]);
});

test('a stored message becomes one signal, also when the job runs twice at once', async () => {
  const connected = await connect();
  await runJobs('keepCalendly');
  const body = calendly.writeMessage(calendly.book(), 'invitee.created');
  const message = readCalendlyMessage(body);
  const meetings = message.status === 'meeting' ? [message.meeting] : [];
  const { id: subscriptionId } = await requireSubscription(connected);
  for (let times = 0; times < 2; times += 1) {
    await storeMeetings(database, { subscriptionId, meetings, at: access.now() });
  }

  await Promise.all([runJobs('recordMeetings'), runJobs('recordMeetings')]);

  expect(await connected.listHits()).toEqual([['noor@haddad.example', 'booked']]);
  const readMessages = () =>
    query(
      'select email, person_name, meeting_type from calendly_messages where workspace_id = $1',
      [connected.workspaceId],
    );
  expect(await readMessages()).toEqual([{ email: null, person_name: null, meeting_type: null }]);
  clock.aheadMs = 59 * day;
  await runJobs('purgeMeetingMessages');
  expect(await readMessages()).toHaveLength(1);
  clock.aheadMs = 61 * day;
  await runJobs('purgeMeetingMessages');
  expect(await readMessages()).toEqual([]);
});

test('switches the messages on again within the hour and reads the missed meetings', async () => {
  const connected = await connect();
  await runJobs(...everyMinute);
  const before = await findAtCalendly(connected);
  const old = await requireSubscription(connected);

  clock.aheadMs = 30 * minute;
  calendly.changeSubscription(before.id, {
    retryStartedAt: new Date(Date.now() + 10 * minute).toISOString(),
  });
  await runJobs(...everyMinute);
  expect((await requireSubscription(connected)).heardUntil).toEqual(old.heardUntil);
  expect((await findAtCalendly(connected)).id).toBe(before.id);

  clock.aheadMs = 25 * hour;
  calendly.changeSubscription(before.id, { state: 'disabled' });
  const missed = Array.from({ length: 25 }, (_, index) => {
    const bookedAt = new Date(Date.now() + (index + 1) * 30 * minute).toISOString();
    return calendly.book({ email: `person${String(index)}@haddad.example`, bookedAt }).email;
  });
  calendly.book({
    ...{ email: 'cancelled@haddad.example', bookedAt: new Date(0).toISOString() },
    cancelledAt: new Date(Date.now() + 2 * hour).toISOString(),
  });
  await runJobs(...everyMinute);
  const after = await findAtCalendly(connected);
  expect(after.url).not.toBe(before.url);
  expect(after.signing_key).not.toBe(before.signing_key);
  expect(calendly.listSubscriptions().map(({ id }) => id)).not.toContain(before.id);
  await runJobs(...everyMinute);

  const hits = await connected.listHits();
  expect(hits.map(([email]) => email).toSorted()).toEqual(
    [...missed, 'cancelled@haddad.example'].toSorted(),
  );
  expect(hits).toContainEqual(['cancelled@haddad.example', 'cancelled']);
  expect(await connected.read()).toMatchObject({ missedSince: null, missedPage: null });
});

test('goes on later when Calendly breaks, asks to wait or refuses', async () => {
  const connected = await connect();
  const path = /webhook_subscriptions$/;
  fake.interrupt({ platform: 'calendly', path, answer: 'connection_lost' });
  await runJobs('keepCalendly');
  expect(await connected.read()).toMatchObject({ externalId: null, refusedAt: null });
  await runJobs('keepCalendly');
  expect(await connected.read()).toMatchObject({ externalId: null });

  clock.aheadMs = 6 * minute;
  fake.interrupt({ platform: 'calendly', path, times: 2, answer: { status: 403 } });
  await runJobs('keepCalendly');
  expect((await requireSubscription(connected)).refusedAt).toBeInstanceOf(Date);

  clock.aheadMs = 40 * minute;
  await runJobs('keepCalendly');
  expect(await connected.read()).toMatchObject({ refusedAt: null, reads: 'organization' });
  expect(log).toHaveBeenCalledWith(
    'warn',
    'Calendly was not asked for its messages',
    expect.objectContaining({ connectionId: connected.connectionId }),
  );
});

test('a refused sign-in is signed out, and signing in again listens again', async () => {
  const connected = await connect();
  const { connectionId, workspaceId } = connected;
  await runJobs('keepCalendly');
  const before = await findAtCalendly(connected);
  fake.signOut('calendly');
  clock.aheadMs = 31 * minute;
  await runJobs('keepCalendly');
  const readStatus = async () => {
    const [row] = await query<{ status: string }>('select status from connections where id = $1', [
      connectionId,
    ]);
    return row?.status;
  };
  expect(await readStatus()).toBe('signed_out');
  expect(
    await query("select subject from notices where workspace_id = $1 and key like 'signed-out:%'", [
      workspaceId,
    ]),
  ).toEqual([{ subject: 'Calendly signed you out' }]);

  calendly.changeSubscription(before.id, { state: 'disabled' });
  clock.aheadMs = 0;
  await connectAccount({ database, access, workspaceId, platform: 'calendly' });
  clock.aheadMs = 32 * minute;
  await runJobs('keepCalendly');
  expect(await readStatus()).toBe('connected');
  expect((await findAtCalendly(connected)).id).not.toBe(before.id);
});

const wiped = [{ status: 'closed', access_token: null, refresh_token: null }];

function readConnectionRow({ connectionId }: Connected) {
  return query('select status, access_token, refresh_token from connections where id = $1', [
    connectionId,
  ]);
}

test('disconnecting removes the messages at Calendly, the tokens and the signals', async () => {
  const connected = await connect();
  const { connectionId, workspaceId } = connected;
  await runJobs('keepCalendly');
  const made = await findAtCalendly(connected);
  const signedIn = fake.countSignedIn('calendly');
  clock.aheadMs = 3 * hour;

  await startClosing(database, { workspaceId, connectionId, at: access.now() });
  expect(await readSignalStates(connected)).toEqual([{ enabled: false }]);
  await run('connectionClose', connectionId);

  expect(calendly.listSubscriptions().map(({ id }) => id)).not.toContain(made.id);
  expect(fake.countSignedIn('calendly')).toBe(signedIn - 1);
  expect(await readConnectionRow(connected)).toEqual(wiped);
  expect(await connected.read()).toBeUndefined();
});

test('disconnecting ends too when Calendly no longer knows the sign-in', async () => {
  const connected = await connect();
  const { connectionId, workspaceId } = connected;
  await runJobs('keepCalendly');
  fake.signOut('calendly');

  await startClosing(database, { workspaceId, connectionId, at: access.now() });
  await run('connectionClose', connectionId);

  expect(await readConnectionRow(connected)).toEqual(wiped);
  expect(await connected.read()).toBeUndefined();
  expect(log).toHaveBeenCalledWith(
    'warn',
    'Calendly did not remove its messages',
    expect.objectContaining({ connectionId }),
  );
});

test('a deleted workspace leaves nothing at Calendly', async () => {
  const connected = await connect();
  await runJobs('keepCalendly');
  const made = await findAtCalendly(connected);
  await query('update workspaces set deleted_at = now() where id = $1', [connected.workspaceId]);

  await cleanAudiences(openArea().context, connected.workspaceId);

  expect(calendly.listSubscriptions().map(({ id }) => id)).not.toContain(made.id);
  expect(await connected.read()).toBeUndefined();
});

test('after changing the key the signing keys are sealed again', async () => {
  const connected = await connect();
  await runJobs('keepCalendly');
  const made = await findAtCalendly(connected);
  const newKey = { ...settings, CONNECTION_KEY: Buffer.alloc(32, 9).toString('base64') };
  const both = { ...newKey, CONNECTION_KEY_PREVIOUS: settings.CONNECTION_KEY };

  await openArea(both).job('rewriteOldCiphertexts');

  const { id, signingKey } = await requireSubscription(connected);
  const place = { workspaceId: connected.workspaceId, recordId: id, column: 'signing_key' };
  expect(openArea(newKey).tools.access.vault?.open(signingKey, place)).toBe(made.signing_key);
});

test('does nothing while Calendly is not set up', async () => {
  const connected = await connect();
  await openJobs({ ...settings, CALENDLY_CLIENT_ID: '', CALENDLY_CLIENT_SECRET: '' })(
    ...everyMinute,
  );
  expect(await connected.read()).toBeUndefined();
});
