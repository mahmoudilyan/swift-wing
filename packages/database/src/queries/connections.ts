import { isAdPlatform, platformLabels } from '@swift-wing/shared';
import type { AccountState, AdPlatform, Platform } from '@swift-wing/shared';
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  audiences,
  audienceTargets,
  connections,
  connectionSignIns,
  trackedSignals,
  workflowUses,
  workflowVersions,
  workflows,
  workspaces,
} from '../schema/index.ts';
import type { connectionStatus, workflowResource } from '../schema/index.ts';
import { connectTargets } from './audience-targets.ts';
import { checkSubscriptionAgain } from './calendly-subscriptions.ts';
import { isLiveConnection } from './live-connection.ts';
import { recordNotice } from './notices.ts';
import { isOwnSignal } from './signal-names.ts';
import { takeId } from './take-id.ts';

export type ConnectionStatus = (typeof connectionStatus.enumValues)[number];
export type WorkflowResource = (typeof workflowResource.enumValues)[number];

export type Account = {
  platform: Platform;
  state: AccountState;
  connectionId: string | null;
  name: string | null;
  signedOutAt: Date | null;
  signInEndsAt: Date | null;
  scopes: readonly string[];
};

type Reader = Pick<Database, 'select'>;
type PlatformsSetUp = { platformsSetUp: readonly Platform[] };

export type SealedTokens = { accessToken: string; refreshToken: string | null };

export type TokenFacts = {
  scopes: readonly string[];
  accessTokenExpiresAt: Date | undefined;
  signInEndsAt: Date | undefined;
};

export async function findAccounts(
  database: Reader,
  { workspaceId, platformsSetUp }: PlatformsSetUp & { workspaceId: string },
): Promise<Record<Platform, Account>> {
  const found = await database
    .select({
      platform: connections.platform,
      status: connections.status,
      connectionId: connections.id,
      name: connections.externalAccountName,
      signedOutAt: connections.signedOutAt,
      signInEndsAt: connections.signInEndsAt,
      scopes: connections.scopes,
    })
    .from(connections)
    .where(and(eq(connections.workspaceId, workspaceId), isLiveConnection));

  function describe(platform: Platform): Account {
    const live = found.find((connection) => connection.platform === platform);
    const nothing = {
      platform,
      connectionId: null,
      name: null,
      signedOutAt: null,
      signInEndsAt: null,
      scopes: [],
    };
    if (!platformsSetUp.includes(platform)) {
      return { ...nothing, state: 'not_set_up' };
    }
    if (live === undefined) {
      return { ...nothing, state: 'not_connected' };
    }
    const { status, ...connection } = live;
    return { ...connection, state: status === 'connected' ? 'connected' : 'signed_out' };
  }

  return {
    linkedin: describe('linkedin'),
    meta: describe('meta'),
    google_ads: describe('google_ads'),
    hubspot: describe('hubspot'),
    slack: describe('slack'),
    calendly: describe('calendly'),
  };
}

export async function findDestination(
  database: Reader,
  { platform, ...request }: PlatformsSetUp & { workspaceId: string; platform: Platform },
): Promise<Account> {
  return (await findAccounts(database, request))[platform];
}

export async function findLiveConnection(
  database: Reader,
  { workspaceId, platform }: { workspaceId: string; platform: Platform },
) {
  const [found] = await database
    .select({
      id: connections.id,
      status: connections.status,
      externalAccountId: connections.externalAccountId,
      externalAccountName: connections.externalAccountName,
    })
    .from(connections)
    .where(
      and(
        eq(connections.workspaceId, workspaceId),
        eq(connections.platform, platform),
        isLiveConnection,
      ),
    );
  return found;
}

export async function findLastDisconnect(
  database: Reader,
  { workspaceId, platform }: { workspaceId: string; platform: Platform },
) {
  const [found] = await database
    .select({
      externalAccountId: connections.externalAccountId,
      externalAccountName: connections.externalAccountName,
      closedAt: connections.closedAt,
    })
    .from(connections)
    .where(
      and(
        eq(connections.workspaceId, workspaceId),
        eq(connections.platform, platform),
        inArray(connections.status, ['closing', 'closed']),
      ),
    )
    .orderBy(desc(connections.createdAt), desc(connections.id))
    .limit(1);
  return found;
}

export async function readConnection(database: Reader, connectionId: string) {
  const [found] = await database.select().from(connections).where(eq(connections.id, connectionId));
  return found;
}

export type ConnectionRecord = NonNullable<Awaited<ReturnType<typeof readConnection>>>;

export async function claimTokenRefresh(
  database: Pick<Database, 'update'>,
  { connectionId, forMs }: { connectionId: string; forMs: number },
): Promise<boolean> {
  const { rowCount } = await database
    .update(connections)
    .set({
      refreshClaimedUntil: sql`clock_timestamp() + ${forMs} * interval '1 millisecond'`,
    })
    .where(
      and(
        eq(connections.id, connectionId),
        eq(connections.status, 'connected'),
        or(
          isNull(connections.refreshClaimedUntil),
          lte(connections.refreshClaimedUntil, sql`clock_timestamp()`),
        ),
      ),
    );
  return rowCount === 1;
}

export async function saveConnectionTokens(
  database: Pick<Database, 'update'>,
  {
    connectionId,
    tokenVersion,
    tokens,
  }: { connectionId: string; tokenVersion: number; tokens: SealedTokens & TokenFacts },
): Promise<boolean> {
  const { scopes, accessTokenExpiresAt, signInEndsAt, ...sealed } = tokens;
  const { rowCount } = await database
    .update(connections)
    .set({
      ...sealed,
      scopes: [...scopes],
      accessTokenExpiresAt: accessTokenExpiresAt ?? null,
      signInEndsAt: signInEndsAt ?? null,
      tokenVersion: tokenVersion + 1,
      refreshClaimedUntil: null,
    })
    .where(
      and(
        eq(connections.id, connectionId),
        eq(connections.tokenVersion, tokenVersion),
        inArray(connections.status, ['connected', 'closing']),
      ),
    );
  return rowCount === 1;
}

export async function countWorkflowsUsing(
  database: Reader,
  {
    workspaceId,
    resource,
    resourceId,
  }: { workspaceId: string; resource: WorkflowResource; resourceId?: string },
): Promise<number> {
  const [found] = await database
    .select({ total: countDistinct(workflows.id) })
    .from(workflowUses)
    .innerJoin(workflowVersions, eq(workflowVersions.id, workflowUses.versionId))
    .innerJoin(
      workflows,
      and(
        eq(workflows.id, workflowVersions.workflowId),
        eq(workflows.currentVersion, workflowVersions.number),
      ),
    )
    .where(
      and(
        eq(workflows.workspaceId, workspaceId),
        isNull(workflows.deletedAt),
        eq(workflowUses.resource, resource),
        resourceId === undefined ? undefined : eq(workflowUses.resourceId, resourceId),
      ),
    );
  return found?.total ?? 0;
}

export async function countAudiencesOn(
  database: Reader,
  { workspaceId, platform }: { workspaceId: string; platform: Platform },
): Promise<number> {
  const [found] = await database
    .select({ total: countDistinct(audiences.id) })
    .from(audienceTargets)
    .innerJoin(audiences, eq(audiences.id, audienceTargets.audienceId))
    .where(
      and(
        eq(audienceTargets.workspaceId, workspaceId),
        eq(audienceTargets.platform, platform),
        isNull(audienceTargets.removedAt),
        isNull(audiences.deletedAt),
      ),
    );
  return found?.total ?? 0;
}

async function countSignals(
  database: Reader,
  { workspaceId, which }: { workspaceId: string; which: SQL },
): Promise<number> {
  const [found] = await database
    .select({ total: count() })
    .from(trackedSignals)
    .where(and(isOwnSignal(workspaceId), which, isNotNull(trackedSignals.enabledSince)));
  return found?.total ?? 0;
}

const lossWords: Record<Exclude<Platform, AdPlatform> | 'ads', string> = {
  ads: 'Your audiences stop updating until you sign in again.',
  hubspot: 'Your workflows stop at this step until you sign in again.',
  slack: 'Your workflows stop at this step until you sign in again.',
  calendly: 'Your meeting signals may miss meetings until you sign in again.',
};
const customerWords = 'Signals that leave out customers wait until you sign in again.';

async function describeLoss(
  database: Reader,
  { workspaceId, platform }: { workspaceId: string; platform: Platform },
) {
  if (isAdPlatform(platform)) {
    const total = await countAudiencesOn(database, { workspaceId, platform });
    return total === 0 ? undefined : lossWords.ads;
  }
  if (platform === 'calendly') {
    const which = eq(trackedSignals.kind, 'meeting');
    const total = await countSignals(database, { workspaceId, which });
    return total === 0 ? undefined : lossWords.calendly;
  }
  const using = await countWorkflowsUsing(database, { workspaceId, resource: platform });
  const which = sql`${trackedSignals.leaveOutCustomers}`;
  const waiting = platform === 'hubspot' ? await countSignals(database, { workspaceId, which }) : 0;
  const words = [
    ...(using === 0 ? [] : [lossWords[platform]]),
    ...(waiting === 0 ? [] : [customerWords]),
  ];
  return words.length === 0 ? undefined : words.join(' ');
}

export function markSignedOut(
  database: Database | Transaction,
  { connectionId, tokenVersion, at }: { connectionId: string; tokenVersion: number; at: Date },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const [signedOut] = await transaction
      .update(connections)
      .set({ status: 'signed_out', signedOutAt: at, refreshClaimedUntil: null })
      .where(
        and(
          eq(connections.id, connectionId),
          eq(connections.tokenVersion, tokenVersion),
          eq(connections.status, 'connected'),
        ),
      )
      .returning({ workspaceId: connections.workspaceId, platform: connections.platform });
    if (signedOut === undefined) {
      return false;
    }
    const text = await describeLoss(transaction, signedOut);
    if (text !== undefined) {
      await recordNotice(transaction, {
        workspaceId: signedOut.workspaceId,
        kind: 'failure',
        key: `signed-out:${connectionId}:${tokenVersion}`,
        subject: `${platformLabels[signedOut.platform]} signed you out`,
        text,
        path: '/settings/integrations',
      });
    }
    return true;
  });
}

export function listEndedConnections(database: Reader, at: Date) {
  return database
    .select({ connectionId: connections.id, tokenVersion: connections.tokenVersion })
    .from(connections)
    .where(and(eq(connections.status, 'connected'), lte(connections.signInEndsAt, at)));
}

export async function blockConnection(
  database: Pick<Database, 'update'>,
  { connectionId, until }: { connectionId: string; until: Date },
) {
  await database
    .update(connections)
    .set({ blockedUntil: sql`greatest(${connections.blockedUntil}, ${until.toISOString()})` })
    .where(eq(connections.id, connectionId));
}

export type NewConnection = TokenFacts & {
  workspaceId: string;
  platform: Platform;
  signInId: string;
  account: {
    id: string;
    name: string;
    currency: string | undefined;
    loginAccountId: string | undefined;
  };
  person: { id: string; name: string | undefined };
  connectedBy: string;
  mayReplace: boolean;
  seal: (connectionId: string) => SealedTokens;
};

export type SavedConnection =
  | { status: 'saved'; connectionId: string; targetIds: string[] }
  | { status: 'other_account' | 'sign_in_used' };

async function finishSignIn(
  transaction: Transaction,
  { signInId, connectionId }: { signInId: string; connectionId: string },
) {
  const { rowCount } = await transaction
    .update(connectionSignIns)
    .set({
      status: 'finished',
      connectionId,
      accessToken: null,
      refreshToken: null,
      codeVerifier: null,
    })
    .where(
      and(
        eq(connectionSignIns.id, signInId),
        inArray(connectionSignIns.status, ['exchanging', 'choosing']),
      ),
    );
  return rowCount === 1;
}

async function lockLiveConnection(
  transaction: Transaction,
  { workspaceId, platform }: Pick<NewConnection, 'platform' | 'workspaceId'>,
) {
  await transaction.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`connection ${workspaceId} ${platform}`}, 0))`,
  );
  const [live] = await transaction
    .select({ id: connections.id, accountId: connections.externalAccountId })
    .from(connections)
    .where(
      and(
        eq(connections.workspaceId, workspaceId),
        eq(connections.platform, platform),
        isLiveConnection,
      ),
    )
    .for('no key update');
  return live;
}

class SignInUsed extends Error {}

export async function saveConnection(
  database: Database,
  {
    workspaceId,
    platform,
    signInId,
    account,
    person,
    connectedBy,
    mayReplace,
    seal,
    ...facts
  }: NewConnection,
): Promise<SavedConnection> {
  const values = {
    status: 'connected' as const,
    externalAccountId: account.id,
    externalAccountName: account.name,
    currency: account.currency ?? null,
    loginAccountId: account.loginAccountId ?? null,
    externalUserId: person.id,
    externalUserName: person.name ?? null,
    scopes: [...facts.scopes],
    accessTokenExpiresAt: facts.accessTokenExpiresAt ?? null,
    signInEndsAt: facts.signInEndsAt ?? null,
    refreshClaimedUntil: null,
    blockedUntil: null,
    signedOutAt: null,
    connectedBy,
  };
  try {
    return await database.transaction(async (transaction): Promise<SavedConnection> => {
      const live = await lockLiveConnection(transaction, { workspaceId, platform });
      if (live !== undefined && live.accountId !== account.id && !mayReplace) {
        return { status: 'other_account' };
      }
      const connectionId = live?.id ?? (await takeId(transaction));
      const sealed = seal(connectionId);
      if (live === undefined) {
        await transaction
          .insert(connections)
          .values({ id: connectionId, workspaceId, platform, ...values, ...sealed });
      } else {
        await transaction
          .update(connections)
          .set({ ...values, ...sealed, tokenVersion: sql`${connections.tokenVersion} + 1` })
          .where(eq(connections.id, connectionId));
        await checkSubscriptionAgain(transaction, {
          connectionId,
          isOtherAccount: live.accountId !== account.id,
        });
      }
      if (!(await finishSignIn(transaction, { signInId, connectionId }))) {
        throw new SignInUsed();
      }
      const targetIds = await connectTargets(transaction, {
        workspaceId,
        platform,
        externalAccountId: account.id,
      });
      return { status: 'saved', connectionId, targetIds };
    });
  } catch (error) {
    if (error instanceof SignInUsed) {
      return { status: 'sign_in_used' };
    }
    throw error;
  }
}

export async function isGrantShared(
  database: Reader,
  {
    platform,
    reaches,
    personId,
    placeId,
    exceptId,
  }: {
    platform: Platform;
    reaches: 'same_person' | 'same_place';
    personId: string;
    placeId: string | undefined;
    exceptId: string;
  },
): Promise<boolean> {
  const sharesConnection =
    reaches === 'same_person'
      ? eq(connections.externalUserId, personId)
      : eq(connections.externalAccountId, placeId ?? '');
  const [[connection], [signIn]] = await Promise.all([
    database
      .select({ id: connections.id })
      .from(connections)
      .where(
        and(
          eq(connections.platform, platform),
          isLiveConnection,
          sharesConnection,
          ne(connections.id, exceptId),
        ),
      )
      .limit(1),
    database
      .select({ id: connectionSignIns.id })
      .from(connectionSignIns)
      .where(
        and(
          eq(connectionSignIns.platform, platform),
          eq(connectionSignIns.status, 'choosing'),
          eq(connectionSignIns.externalUserId, personId),
          gt(connectionSignIns.expiresAt, sql`now()`),
          ne(connectionSignIns.id, exceptId),
        ),
      )
      .limit(1),
  ]);
  return connection !== undefined || signIn !== undefined;
}

export async function findAccountProblem(
  database: Reader,
  { workspaceId }: { workspaceId: string },
): Promise<string | null> {
  const signedOut = await database
    .select({ platform: connections.platform })
    .from(connections)
    .where(and(eq(connections.workspaceId, workspaceId), eq(connections.status, 'signed_out')));
  const [first, ...others] = signedOut;
  if (first === undefined) {
    return null;
  }
  return others.length === 0
    ? `${platformLabels[first.platform]} has signed out`
    : `${signedOut.length} accounts have signed out`;
}

export function listConnectedAccounts(database: Reader, platform?: Platform) {
  const owner = database
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.id, connections.workspaceId), isNull(workspaces.deletedAt)));
  return database
    .select({
      connectionId: connections.id,
      platform: connections.platform,
      accessTokenExpiresAt: connections.accessTokenExpiresAt,
      hasRefreshToken: sql<boolean>`${connections.refreshToken} is not null`,
    })
    .from(connections)
    .where(
      and(
        eq(connections.status, 'connected'),
        platform === undefined ? undefined : eq(connections.platform, platform),
        exists(owner),
      ),
    );
}
