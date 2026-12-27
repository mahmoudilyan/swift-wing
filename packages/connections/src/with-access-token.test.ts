import { expect, test, vi } from 'vitest';
import type { OAuthClient, Tokens } from './oauth-client.ts';
import { PlatformError } from './platform-error.ts';
import type { PlatformErrorKind } from './platform-error.ts';
import { createClock } from './testing/start-fake-session.ts';
import { withAccessToken } from './with-access-token.ts';
import type { ConnectionStore, StoredConnection } from './with-access-token.ts';

function fail(kind: PlatformErrorKind) {
  return new PlatformError({ kind, platform: 'google_ads', operation: 'test' });
}

function setUp(change: Partial<StoredConnection> = {}) {
  const clock = createClock('2026-12-27T09:00:00Z');
  const connection: StoredConnection = {
    status: 'connected',
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    accessTokenExpiresAt: new Date(clock.now().getTime() + 3_600_000),
    tokenVersion: 1,
    ...change,
  };
  let claimedUntil = 0;

  const store: ConnectionStore = {
    read: () => Promise.resolve({ ...connection }),
    claimRefresh: ({ forMs }) => {
      if (claimedUntil > clock.now().getTime()) return Promise.resolve(false);
      claimedUntil = clock.now().getTime() + forMs;
      return Promise.resolve(true);
    },
    saveTokens: ({ tokens, tokenVersion }) => {
      if (connection.tokenVersion !== tokenVersion) return Promise.resolve();
      Object.assign(connection, tokens, { tokenVersion: tokenVersion + 1 });
      claimedUntil = 0;
      return Promise.resolve();
    },
    markSignedOut: ({ tokenVersion }) => {
      if (connection.tokenVersion === tokenVersion) connection.status = 'signed_out';
      return Promise.resolve();
    },
  };

  const refresh = vi.fn<OAuthClient['refresh']>(({ refreshToken }): Promise<Tokens> => {
    const number = Number(refreshToken.split('-')[1]) + 1;
    return Promise.resolve({
      accessToken: `access-${number}`,
      refreshToken: `refresh-${number}`,
      accessTokenExpiresAt: new Date(clock.now().getTime() + 3_600_000),
      signInEndsAt: undefined,
      scopes: [],
    });
  });
  const oauth: OAuthClient = {
    usesPkce: false,
    requiredScopes: [],
    refreshAheadMs: 300_000,
    buildSignInUrl: () => new URL('https://example.com'),
    exchangeCode: () => Promise.reject(new Error('Not used')),
    refresh,
    readPerson: () => Promise.reject(new Error('Not used')),
    revoke: undefined,
    revokeReaches: 'this_token',
  };
  const wait = (ms: number) => {
    clock.move(ms);
    return Promise.resolve();
  };

  return {
    clock,
    connection,
    refresh,
    store,
    use: <Result>(call: (accessToken: string) => Promise<Result>) =>
      withAccessToken({ platform: 'google_ads', oauth, store, now: clock.now, wait }, call),
  };
}

const echo = (accessToken: string) => Promise.resolve(accessToken);

test('uses a fresh token as it is', async () => {
  const { refresh, use } = setUp();
  await expect(use(echo)).resolves.toBe('access-1');
  expect(refresh).not.toHaveBeenCalled();
});

test('refreshes a token that is about to end', async () => {
  const { clock, connection, refresh, use } = setUp();
  clock.move(3_600_000 - 299_000);
  await expect(use(echo)).resolves.toBe('access-2');
  expect(refresh).toHaveBeenCalledExactlyOnceWith({ refreshToken: 'refresh-1' });
  expect(connection).toMatchObject({ tokenVersion: 2, refreshToken: 'refresh-2' });
});

test('makes one refresh for 20 calls at once', async () => {
  const { clock, refresh, use } = setUp();
  clock.move(3_600_001);
  const tokens = await Promise.all(Array.from({ length: 20 }, () => use(echo)));
  expect(new Set(tokens)).toEqual(new Set(['access-2']));
  expect(refresh).toHaveBeenCalledOnce();
});

test('keeps a token that still works when refreshing early fails', async () => {
  const { clock, connection, refresh, use } = setUp();
  clock.move(3_600_000 - 60_000);
  refresh.mockRejectedValueOnce(fail('temporary'));
  await expect(use(echo)).resolves.toBe('access-1');
  expect(connection.status).toBe('connected');
});

test('refreshes once and calls again when the token is rejected', async () => {
  const { connection, refresh, use } = setUp();
  const call = vi.fn((accessToken: string) =>
    accessToken === 'access-1' ? Promise.reject(fail('signed_out')) : echo(accessToken),
  );
  await expect(use(call)).resolves.toBe('access-2');
  expect(call).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledOnce();
  expect(connection.status).toBe('connected');
});

test('signs out when the refreshed token is rejected too', async () => {
  const { connection, use } = setUp();
  await expect(use(() => Promise.reject(fail('signed_out')))).rejects.toMatchObject({
    kind: 'signed_out',
  });
  expect(connection).toMatchObject({ status: 'signed_out', tokenVersion: 2 });
});

test('signs out when the refresh token has ended', async () => {
  const { clock, connection, refresh, use } = setUp();
  clock.move(3_600_001);
  refresh.mockRejectedValue(fail('signed_out'));
  await expect(use(echo)).rejects.toMatchObject({ kind: 'signed_out' });
  expect(connection.status).toBe('signed_out');
});

test('signs out without a refresh token', async () => {
  const { connection, refresh, use } = setUp({ refreshToken: undefined });
  await expect(use(() => Promise.reject(fail('signed_out')))).rejects.toMatchObject({
    kind: 'signed_out',
  });
  expect(refresh).not.toHaveBeenCalled();
  expect(connection.status).toBe('signed_out');
});

test('signs out when the saved token cannot be opened', async () => {
  const { connection, use } = setUp({ accessToken: undefined });
  await expect(use(echo)).rejects.toMatchObject({ kind: 'signed_out' });
  expect(connection.status).toBe('signed_out');
});

test('a late refusal does not sign out an account that was connected again', async () => {
  const { connection, refresh, use } = setUp({ refreshToken: undefined });
  const call = vi.fn((accessToken: string) => {
    if (accessToken === 'new-access') return echo(accessToken);
    Object.assign(connection, { accessToken: 'new-access', tokenVersion: 2 });
    return Promise.reject(fail('signed_out'));
  });
  await expect(use(call)).resolves.toBe('new-access');
  expect(refresh).not.toHaveBeenCalled();
  expect(connection.status).toBe('connected');
});

test.each(['temporary', 'rate_limited', 'no_permission', 'refused'] as const)(
  'passes on %s without a second call',
  async (kind) => {
    const { connection, use } = setUp();
    const call = vi.fn(() => Promise.reject(fail(kind)));
    await expect(use(call)).rejects.toMatchObject({ kind });
    expect(call).toHaveBeenCalledOnce();
    expect(connection.status).toBe('connected');
  },
);

test('a refresh without an answer does not sign out', async () => {
  const { clock, connection, refresh, use } = setUp();
  clock.move(3_600_001);
  refresh.mockRejectedValue(fail('temporary'));
  await expect(use(echo)).rejects.toMatchObject({ kind: 'temporary' });
  expect(connection.status).toBe('connected');
});

test('uses the new sign-in when the old refresh token is refused', async () => {
  const { clock, connection, refresh, use } = setUp();
  clock.move(3_600_001);
  refresh.mockImplementationOnce(() => {
    Object.assign(connection, {
      accessToken: 'new-access',
      accessTokenExpiresAt: new Date(clock.now().getTime() + 3_600_000),
      tokenVersion: 2,
    });
    return Promise.reject(fail('signed_out'));
  });
  await expect(use(echo)).resolves.toBe('new-access');
  expect(connection.status).toBe('connected');
});

test('does not hide that new tokens could not be saved', async () => {
  const { clock, store, use } = setUp();
  clock.move(3_600_000 - 60_000);
  store.saveTokens = () => Promise.reject(new Error('Database is away'));
  const call = vi.fn(echo);
  await expect(use(call)).rejects.toThrow('Database is away');
  expect(call).not.toHaveBeenCalled();
});

test('gives up waiting for a refresh that never ends', async () => {
  const { clock, connection, store, use } = setUp();
  clock.move(3_600_001);
  store.claimRefresh = () => Promise.resolve(false);
  await expect(use(echo)).rejects.toMatchObject({ kind: 'temporary' });
  expect(connection.status).toBe('connected');
});

test.each(['signed_out', 'closing', 'closed'] as const)('refuses a %s account', async (status) => {
  const { use } = setUp({ status });
  const call = vi.fn(echo);
  await expect(use(call)).rejects.toMatchObject({ kind: 'signed_out' });
  expect(call).not.toHaveBeenCalled();
});
