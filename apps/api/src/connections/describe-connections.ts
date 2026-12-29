import {
  countAudiencesOn,
  countWorkflowsUsing,
  findAccounts,
  findLastDisconnect,
  mayReadCompanies,
  readSubscription,
} from '@swift-wing/database';
import type { Account, Database } from '@swift-wing/database';
import { isAdPlatform, platforms } from '@swift-wing/shared';
import type { Platform, PlatformConnection } from '@swift-wing/shared';

type Owner = { workspaceId: string; platform: Platform };

async function countUses(database: Database, { workspaceId, platform }: Owner) {
  if (platform === 'calendly') {
    return { audienceCount: 0, workflowCount: 0 };
  }
  return isAdPlatform(platform)
    ? {
        audienceCount: await countAudiencesOn(database, { workspaceId, platform }),
        workflowCount: 0,
      }
    : {
        audienceCount: 0,
        workflowCount: await countWorkflowsUsing(database, { workspaceId, resource: platform }),
      };
}

async function findStop(database: Database, owner: Owner, { signedOutAt, state }: Account) {
  if (state === 'connected' || signedOutAt !== null) {
    return signedOutAt;
  }
  return (await findLastDisconnect(database, owner))?.closedAt ?? null;
}

function needsSignIn({ platform, scopes, state }: Account) {
  return platform === 'hubspot' && state === 'connected' && !mayReadCompanies(scopes);
}

async function readMeetingsOf(database: Database, { connectionId, platform }: Account) {
  if (platform !== 'calendly' || connectionId === null) {
    return null;
  }
  return (await readSubscription(database, connectionId))?.reads ?? null;
}

async function describeConnection(
  database: Database,
  workspaceId: string,
  account: Account,
): Promise<PlatformConnection> {
  const { connectionId, name, platform, signInEndsAt, signedOutAt, state } = account;
  const owner = { workspaceId, platform };
  const uses = await countUses(database, owner);
  const isUsed = uses.audienceCount + uses.workflowCount > 0;
  const stoppedAt = isUsed ? await findStop(database, owner, account) : null;
  return {
    platform,
    state,
    connection:
      connectionId === null
        ? null
        : {
            id: connectionId,
            accountName: name ?? '',
            signedOutAt: signedOutAt?.toISOString() ?? null,
            signInEndsAt: signInEndsAt?.toISOString() ?? null,
          },
    needsSignIn: needsSignIn(account),
    meetingsOf: await readMeetingsOf(database, account),
    ...uses,
    stoppedAt: stoppedAt?.toISOString() ?? null,
  };
}

export async function describeConnections(
  database: Database,
  {
    workspaceId,
    platformsSetUp,
    names = platforms,
  }: { workspaceId: string; platformsSetUp: readonly Platform[]; names?: readonly Platform[] },
): Promise<PlatformConnection[]> {
  const accounts = await findAccounts(database, { workspaceId, platformsSetUp });
  return Promise.all(
    names.map((name) => describeConnection(database, workspaceId, accounts[name])),
  );
}
