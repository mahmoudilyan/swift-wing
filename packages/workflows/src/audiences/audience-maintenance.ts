import { PlatformError, revokeGrant } from '@swift-wing/connections';
import type { PlatformName } from '@swift-wing/connections';
import {
  endSignIn,
  listClosingConnections,
  listConnectedAccounts,
  listEndedConnections,
  listExpiredSignIns,
  listOpenTargets,
  listRemovedTargets,
  listWaitingTargets,
  markSignedOut,
  requestChangedLists,
  requestDailyChecks,
  requestOptOuts,
} from '@swift-wing/database';
import type { SignIn } from '@swift-wing/database';
import type { Job } from '../areas/area-activities.ts';
import type { AudienceTools } from './audience-tools.ts';
import {
  signalAudienceRemovals,
  signalAudienceResults,
  signalAudienceSyncs,
  signalConnectionCloses,
} from './signal-audiences.ts';

const dayMs = 86_400_000;
const signInsAtOnce = 20;
const refreshEveryMinutes = 10;

export async function forEachOf<Item>(
  items: readonly Item[],
  work: (item: Item) => Promise<void>,
  atOnce = 5,
) {
  for (let start = 0; start < items.length; start += atOnce) {
    await Promise.all(items.slice(start, start + atOnce).map(work));
  }
}

function createSyncAudiences({ access, database, signalWithStart }: AudienceTools): Job {
  return async () => {
    const at = access.now();
    const clock = { at, platformsSetUp: access.platformsSetUp };
    await requestDailyChecks(database, at);
    await requestChangedLists(database, at);
    const optOuts = await requestOptOuts(database, clock);
    const open = await listOpenTargets(database, clock);
    await signalAudienceSyncs(signalWithStart, [...new Set([...optOuts, ...open])], {
      isUrgent: false,
    });
  };
}

function createFollowAudiences({ access, database, signalWithStart }: AudienceTools): Job {
  return async () => {
    const at = access.now();
    const { platformsSetUp } = access;
    const [waiting, removed, closing] = await Promise.all([
      listWaitingTargets(database, { at, platformsSetUp }),
      listRemovedTargets(database, at),
      listClosingConnections(database, at),
    ]);
    await signalAudienceResults(signalWithStart, waiting);
    await signalAudienceRemovals(signalWithStart, removed);
    await signalConnectionCloses(signalWithStart, closing);
  };
}

export async function ignorePlatformErrors(
  { log }: Pick<AudienceTools, 'log'>,
  message: string,
  work: () => Promise<unknown>,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof PlatformError)) {
      throw error;
    }
    log('warn', message, { reason: error.message });
  }
}

async function refreshEarly(tools: AudienceTools, platform: PlatformName) {
  const { access, database } = tools;
  const until = access.now().getTime() + dayMs;
  const accounts = await listConnectedAccounts(database, platform);
  const ending = accounts.filter(
    ({ accessTokenExpiresAt, hasRefreshToken }) =>
      hasRefreshToken && accessTokenExpiresAt !== null && accessTokenExpiresAt.getTime() <= until,
  );
  await forEachOf(ending, ({ connectionId }) =>
    ignorePlatformErrors(tools, 'A sign-in was not renewed', () =>
      access.withAccessToken(connectionId, () => Promise.resolve()),
    ),
  );
}

async function revokeSignIn(tools: AudienceTools, signIn: SignIn) {
  const { access, database } = tools;
  const { accessToken, refreshToken } = access.openTokens(signIn);
  if (accessToken === undefined) {
    return;
  }
  await ignorePlatformErrors(tools, 'A platform did not take back a sign-in', () =>
    revokeGrant(
      { access, database },
      {
        platform: signIn.platform,
        recordId: signIn.id,
        personId: signIn.externalUserId ?? undefined,
        placeId: undefined,
        tokens: {
          accessToken,
          refreshToken,
          scopes: signIn.scopes ?? [],
          accessTokenExpiresAt: signIn.accessTokenExpiresAt ?? undefined,
          signInEndsAt: signIn.signInEndsAt ?? undefined,
        },
      },
    ),
  );
}

async function endExpiredSignIns(tools: AudienceTools) {
  const { access, database } = tools;
  const expired = await listExpiredSignIns(database, { at: access.now(), limit: signInsAtOnce });
  await forEachOf(expired, async (signInId) => {
    const signIn = await endSignIn(database, signInId);
    if (signIn !== undefined) {
      await revokeSignIn(tools, signIn);
    }
  });
}

function createKeepConnections(tools: AudienceTools): Job {
  const { access, database } = tools;
  return async () => {
    const at = access.now();
    for (const ended of await listEndedConnections(database, at)) {
      await markSignedOut(database, { ...ended, at });
    }
    await endExpiredSignIns(tools);
    if (at.getUTCMinutes() % refreshEveryMinutes === 0) {
      await refreshEarly(tools, 'linkedin');
    }
  };
}

export function createAudienceMaintenance(tools: AudienceTools): Record<string, Job> {
  return {
    syncAudiences: createSyncAudiences(tools),
    followAudiences: createFollowAudiences(tools),
    keepConnections: createKeepConnections(tools),
  };
}
