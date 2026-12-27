import { randomUUID } from 'node:crypto';
import {
  createDatabase,
  ensureWorkspace,
  markSignedOut,
  migrateDatabase,
  readConnection,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { createConnectionAccess } from './connection-access.ts';
import { PlatformError } from './platform-error.ts';
import { readConnectionSettings } from './platform-settings.ts';
import { connectAccount } from './testing/connect-account.ts';
import { startFakePlatforms } from './testing/fake-platforms.ts';
import { createClock } from './testing/start-fake-session.ts';

const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
const clock = createClock('2026-08-03T09:00:00Z');
const fake = await startFakePlatforms({ now: clock.now });
const log = vi.fn();

function openAccess(environment: Record<string, string> = {}) {
  return createConnectionAccess({
    database,
    log,
    now: clock.now,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms / 50)),
    settings: readConnectionSettings({
      APP_URL: 'http://localhost:5173',
      CONNECTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      ...fake.environment,
      ...environment,
    }),
  });
}

const access = openAccess();

afterAll(() => Promise.all([close(), fake.stop()]));

beforeEach(() => {
  fake.clearInterruptions();
  fake.requests.length = 0;
  log.mockClear();
});

async function connect(platform: 'google_ads' | 'linkedin') {
  const workspaceId = await ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: null,
  });
  return connectAccount({ database, access, workspaceId, platform });
}

const readToken = ({ accessToken }: { accessToken: string }) => Promise.resolve(accessToken);

function countRefreshes() {
  return fake.requests.filter(({ body }) => JSON.stringify(body).includes('refresh_token')).length;
}

test('refreshes once for 20 calls at the same time and gives all of them the new token', async () => {
  const connectionId = await connect('google_ads');
  const before = await access.withAccessToken(connectionId, readToken);
  fake.requests.length = 0;
  clock.move(3_600_000);

  const tokens = await Promise.all(
    Array.from({ length: 20 }, () => access.withAccessToken(connectionId, readToken)),
  );

  expect(new Set(tokens).size).toBe(1);
  expect(tokens[0]).not.toBe(before);
  expect(countRefreshes()).toBe(1);
  expect(await readConnection(database, connectionId)).toMatchObject({ tokenVersion: 2 });
});

test('stores no token that can be read', async () => {
  const connectionId = await connect('google_ads');
  const record = JSON.stringify(await readConnection(database, connectionId));
  for (const secret of fake.listSecrets()) {
    expect(record).not.toContain(secret);
  }
});

test('signs the account out when its sign-in was revoked', async () => {
  const connectionId = await connect('google_ads');
  fake.signOut('google_ads');
  clock.move(3_600_000);
  await expect(access.withAccessToken(connectionId, readToken)).rejects.toMatchObject({
    kind: 'signed_out',
  });
  expect(await readConnection(database, connectionId)).toMatchObject({ status: 'signed_out' });
});

test('waits as long as the platform asks before anybody calls it again', async () => {
  const connectionId = await connect('linkedin');
  const refused = new PlatformError({
    kind: 'rate_limited',
    platform: 'linkedin',
    operation: 'addPeople',
    retryAfterMs: 120_000,
  });
  await expect(access.withAccessToken(connectionId, () => Promise.reject(refused))).rejects.toBe(
    refused,
  );

  const call = vi.fn(readToken);
  await expect(access.withAccessToken(connectionId, call)).rejects.toMatchObject({
    kind: 'rate_limited',
    platformCode: 'blocked',
  });
  expect(call).not.toHaveBeenCalled();

  clock.move(600_000);
  await access.withAccessToken(connectionId, call);
  expect(call).toHaveBeenCalledTimes(1);
});

test('asks for a new sign-in when the key that sealed the tokens is gone', async () => {
  const connectionId = await connect('linkedin');
  const newKey = Buffer.alloc(32, 9).toString('base64');
  const oldKey = Buffer.alloc(32, 7).toString('base64');

  const rotated = openAccess({ CONNECTION_KEY: newKey, CONNECTION_KEY_PREVIOUS: oldKey });
  expect(await rotated.withAccessToken(connectionId, readToken)).toBeTypeOf('string');

  await expect(
    openAccess({ CONNECTION_KEY: newKey }).withAccessToken(connectionId, readToken),
  ).rejects.toMatchObject({ kind: 'signed_out' });
  expect(log).toHaveBeenCalledWith('error', 'The sign-in of a connection cannot be opened', {
    connectionId,
  });
  expect(await readConnection(database, connectionId)).toMatchObject({ status: 'signed_out' });
});

test('refuses calls to a platform this server no longer has keys for', async () => {
  const connectionId = await connect('linkedin');
  const withoutKeys = openAccess({ LINKEDIN_CLIENT_ID: '', LINKEDIN_CLIENT_SECRET: '' });
  await expect(withoutKeys.withAccessToken(connectionId, readToken)).rejects.toMatchObject({
    kind: 'signed_out',
    platformCode: 'not_set_up',
  });
  expect(await readConnection(database, connectionId)).toMatchObject({ status: 'connected' });
});

test('does not use an account that signed out while a call was waiting', async () => {
  const connectionId = await connect('linkedin');
  await markSignedOut(database, { connectionId, tokenVersion: 1, at: clock.now() });
  const call = vi.fn(readToken);
  await expect(access.withAccessToken(connectionId, call)).rejects.toMatchObject({
    kind: 'signed_out',
  });
  expect(call).not.toHaveBeenCalled();
});
