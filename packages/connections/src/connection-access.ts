import { setTimeout } from 'node:timers/promises';
import {
  blockConnection,
  claimTokenRefresh,
  markSignedOut,
  readConnection,
  saveConnectionTokens,
} from '@swift-wing/database';
import type { ConnectionRecord, Database } from '@swift-wing/database';
import type { AdAccountAccess } from './ad-platform.ts';
import { createPlatforms } from './create-platforms.ts';
import type { Platforms } from './create-platforms.ts';
import type { PlatformDependencies } from './http.ts';
import type { Tokens } from './oauth-client.ts';
import { PlatformError } from './platform-error.ts';
import type { PlatformName } from './platform-error.ts';
import { listPlatformsSetUp } from './platform-settings.ts';
import type { ConnectionSettings } from './platform-settings.ts';
import { chooseWaitMs } from './sending-limits.ts';
import { createTokenVault } from './token-vault.ts';
import type { TokenVault } from './token-vault.ts';
import { withAccessToken } from './with-access-token.ts';
import type { ConnectionStore, StoredConnection } from './with-access-token.ts';

export type ConnectionLog = (
  level: 'info' | 'warn' | 'error',
  message: string,
  details?: Record<string, unknown>,
) => void;

export type AccountAccess = AdAccountAccess & { connection: ConnectionRecord };

export type ConnectionAccess = {
  appUrl: string | undefined;
  platforms: Platforms;
  platformsSetUp: readonly PlatformName[];
  vault: TokenVault | undefined;
  now: () => Date;
  sealTokens: (
    tokens: Pick<Tokens, 'accessToken' | 'refreshToken'>,
    owner: { workspaceId: string; recordId: string },
  ) => { accessToken: string; refreshToken: string | null };
  openTokens: (record: SealedRecord) => { accessToken?: string; refreshToken?: string };
  withAccessToken: <Result>(
    connectionId: string,
    call: (access: AccountAccess) => Promise<Result>,
    options?: { earlierWaits?: number },
  ) => Promise<Result>;
};

export type SealedRecord = {
  id: string;
  workspaceId: string;
  accessToken: string | null;
  refreshToken: string | null;
};

type AccessOptions = {
  database: Database;
  settings: ConnectionSettings;
  log: ConnectionLog;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  wait?: (ms: number) => Promise<void>;
};

function createReport(log: ConnectionLog): NonNullable<PlatformDependencies['report']> {
  return ({ event, ...details }) => {
    log(event === 'entries_refused' ? 'warn' : 'error', `Ad platform: ${event}`, details);
  };
}

export function createConnectionAccess({
  database,
  settings,
  log,
  fetch = globalThis.fetch,
  now = () => new Date(),
  wait = async (ms) => {
    await setTimeout(ms);
  },
}: AccessOptions): ConnectionAccess {
  const platforms = createPlatforms(settings, { fetch, now, report: createReport(log) });
  const vault = settings.tokenKeys && createTokenVault(settings.tokenKeys);

  function requireVault() {
    if (vault === undefined) throw new Error('CONNECTION_KEY is not set');
    return vault;
  }

  const sealTokens: ConnectionAccess['sealTokens'] = (tokens, owner) => ({
    accessToken: requireVault().seal(tokens.accessToken, { ...owner, column: 'access_token' }),
    refreshToken:
      tokens.refreshToken === undefined
        ? null
        : requireVault().seal(tokens.refreshToken, { ...owner, column: 'refresh_token' }),
  });

  const openTokens: ConnectionAccess['openTokens'] = ({ id, workspaceId, ...sealed }) => {
    const owner = { workspaceId, recordId: id };
    const accessToken =
      sealed.accessToken === null
        ? undefined
        : vault?.open(sealed.accessToken, { ...owner, column: 'access_token' });
    const refreshToken =
      sealed.refreshToken === null
        ? undefined
        : vault?.open(sealed.refreshToken, { ...owner, column: 'refresh_token' });
    return {
      ...(accessToken === undefined ? {} : { accessToken }),
      ...(refreshToken === undefined ? {} : { refreshToken }),
    };
  };

  function toStored(record: ConnectionRecord): StoredConnection {
    const { accessToken, refreshToken } = openTokens(record);
    if (accessToken === undefined && record.accessToken !== null) {
      log('error', 'The sign-in of a connection cannot be opened', { connectionId: record.id });
    }
    return {
      status: record.status,
      accessToken,
      refreshToken,
      accessTokenExpiresAt: record.accessTokenExpiresAt ?? undefined,
      tokenVersion: record.tokenVersion,
    };
  }

  function createStore(
    connectionId: string,
    workspaceId: string,
    keep: (record: ConnectionRecord) => void,
  ): ConnectionStore {
    return {
      read: async () => {
        const record = await readConnection(database, connectionId);
        if (record === undefined) return undefined;
        keep(record);
        return toStored(record);
      },
      claimRefresh: ({ forMs }) => claimTokenRefresh(database, { connectionId, forMs }),
      saveTokens: async ({ tokens, tokenVersion }) => {
        const sealed = sealTokens(tokens, { workspaceId, recordId: connectionId });
        await saveConnectionTokens(database, {
          connectionId,
          tokenVersion,
          tokens: { ...tokens, ...sealed },
        });
      },
      markSignedOut: async ({ tokenVersion }) => {
        await markSignedOut(database, { connectionId, tokenVersion, at: now() });
      },
    };
  }

  async function blockIfLimited(error: unknown, connectionId: string, earlierWaits: number) {
    if (error instanceof PlatformError && error.kind === 'rate_limited') {
      const until = new Date(now().getTime() + chooseWaitMs({ error, earlierWaits }));
      await blockConnection(database, { connectionId, until });
    }
  }

  function refuse(platform: PlatformName, platformCode: string) {
    return new PlatformError({
      kind: 'signed_out',
      platform,
      operation: 'withAccessToken',
      platformCode,
    });
  }

  function assertOpen({ platform, blockedUntil }: ConnectionRecord) {
    const waitMs = (blockedUntil?.getTime() ?? 0) - now().getTime();
    if (waitMs > 0) {
      throw new PlatformError({
        kind: 'rate_limited',
        platform,
        operation: 'withAccessToken',
        platformCode: 'blocked',
        retryAfterMs: waitMs,
      });
    }
  }

  return {
    appUrl: settings.appUrl,
    platforms,
    platformsSetUp: listPlatformsSetUp(settings),
    vault,
    now,
    sealTokens,
    openTokens,
    withAccessToken: async (connectionId, call, { earlierWaits = 0 } = {}) => {
      const found = await readConnection(database, connectionId);
      if (found === undefined) throw new Error(`There is no connection ${connectionId}`);
      const adapter = platforms[found.platform];
      if (adapter === undefined) throw refuse(found.platform, 'not_set_up');
      assertOpen(found);
      let latest = found;
      const store = createStore(connectionId, found.workspaceId, (record) => {
        latest = record;
      });
      try {
        return await withAccessToken(
          { platform: found.platform, oauth: adapter.oauth, store, now, wait },
          (accessToken) =>
            call({
              accessToken,
              accountId: latest.externalAccountId,
              loginAccountId: latest.loginAccountId ?? undefined,
              connection: latest,
            }),
        );
      } catch (error) {
        await blockIfLimited(error, connectionId, earlierWaits);
        throw error;
      }
    },
  };
}
