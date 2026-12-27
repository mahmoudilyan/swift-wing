import type { OAuthClient, Tokens } from './oauth-client.ts';
import { PlatformError, isSignedOut } from './platform-error.ts';
import type { PlatformName } from './platform-error.ts';

export type StoredConnection = {
  status: 'connected' | 'signed_out' | 'closing' | 'closed';
  accessToken: string | undefined;
  refreshToken: string | undefined;
  accessTokenExpiresAt: Date | undefined;
  tokenVersion: number;
};

export type ConnectionStore = {
  read: () => Promise<StoredConnection | undefined>;
  claimRefresh: (input: { forMs: number }) => Promise<boolean>;
  saveTokens: (input: { tokens: Tokens; tokenVersion: number }) => Promise<void>;
  markSignedOut: (input: { tokenVersion: number }) => Promise<void>;
};

type UsableConnection = StoredConnection & { accessToken: string };

const claimMs = 30_000;
const pollMs = 500;

export async function withAccessToken<Result>(
  {
    platform,
    oauth,
    store,
    now,
    wait,
  }: {
    platform: PlatformName;
    oauth: OAuthClient;
    store: ConnectionStore;
    now: () => Date;
    wait: (ms: number) => Promise<void>;
  },
  call: (accessToken: string) => Promise<Result>,
): Promise<Result> {
  function fail(kind: 'signed_out' | 'temporary') {
    return new PlatformError({ kind, platform, operation: 'withAccessToken' });
  }

  function endsWithin(connection: StoredConnection, ms: number) {
    const endsAt = connection.accessTokenExpiresAt?.getTime();
    return endsAt !== undefined && endsAt - now().getTime() <= ms;
  }

  async function readUsable(): Promise<UsableConnection> {
    const connection = await store.read();
    if (connection?.status !== 'connected') throw fail('signed_out');
    if (connection.accessToken === undefined) {
      await store.markSignedOut({ tokenVersion: connection.tokenVersion });
      throw fail('signed_out');
    }
    return { ...connection, accessToken: connection.accessToken };
  }

  async function refreshClaimed(tokenVersion: number): Promise<UsableConnection> {
    const connection = await readUsable();
    if (connection.tokenVersion !== tokenVersion) return connection;
    if (connection.refreshToken === undefined) throw fail('signed_out');
    try {
      const tokens = await oauth.refresh({ refreshToken: connection.refreshToken });
      await store.saveTokens({ tokens, tokenVersion });
    } catch (error) {
      if (!isSignedOut(error)) throw error;
      const latest = await readUsable();
      if (latest.tokenVersion !== tokenVersion) return latest;
      await store.markSignedOut({ tokenVersion });
      throw error;
    }
    return readUsable();
  }

  async function refreshOnce(tokenVersion: number): Promise<UsableConnection> {
    for (let waitedMs = 0; waitedMs <= claimMs; waitedMs += pollMs) {
      if (await store.claimRefresh({ forMs: claimMs })) return refreshClaimed(tokenVersion);
      await wait(pollMs);
      const connection = await readUsable();
      if (connection.tokenVersion !== tokenVersion) return connection;
    }
    throw fail('temporary');
  }

  async function refreshAhead(connection: UsableConnection): Promise<UsableConnection> {
    if (connection.refreshToken === undefined || !endsWithin(connection, oauth.refreshAheadMs)) {
      return connection;
    }
    if (endsWithin(connection, 0)) return refreshOnce(connection.tokenVersion);
    if (!(await store.claimRefresh({ forMs: claimMs }))) return connection;
    try {
      return await refreshClaimed(connection.tokenVersion);
    } catch (error) {
      if (!(error instanceof PlatformError) || isSignedOut(error)) throw error;
      return connection;
    }
  }

  async function replaceRejected(rejected: UsableConnection, reason: PlatformError) {
    const latest = await readUsable();
    if (latest.tokenVersion !== rejected.tokenVersion) return latest;
    if (latest.refreshToken !== undefined) return refreshOnce(latest.tokenVersion);
    await store.markSignedOut({ tokenVersion: latest.tokenVersion });
    throw reason;
  }

  const connection = await refreshAhead(await readUsable());
  try {
    return await call(connection.accessToken);
  } catch (error) {
    if (!isSignedOut(error)) throw error;
    const replacement = await replaceRejected(connection, error);
    try {
      return await call(replacement.accessToken);
    } catch (secondError) {
      if (isSignedOut(secondError)) {
        await store.markSignedOut({ tokenVersion: replacement.tokenVersion });
      }
      throw secondError;
    }
  }
}
