import { isGrantShared } from '@swift-wing/database';
import type { Database, SignIn } from '@swift-wing/database';
import type { ConnectionAccess, ConnectionLog } from './connection-access.ts';
import type { OAuthClient, Tokens } from './oauth-client.ts';
import { PlatformError } from './platform-error.ts';
import type { PlatformName } from './platform-error.ts';

export type Grant = {
  platform: PlatformName;
  recordId: string;
  tokens: Tokens;
  personId: string | undefined;
  placeId: string | undefined;
};

type Tools = { access: Pick<ConnectionAccess, 'platforms'>; database: Pick<Database, 'select'> };

async function findPerson({ readPerson }: OAuthClient, { personId, tokens }: Grant) {
  return personId ?? (await readPerson({ accessToken: tokens.accessToken })).id;
}

async function findPlace({ platforms }: Tools['access'], { placeId, platform, tokens }: Grant) {
  if (placeId !== undefined || platform !== 'slack') {
    return placeId;
  }
  return (await platforms.slack?.readPlace({ accessToken: tokens.accessToken }))?.id;
}

export async function revokeGrant(
  { access, database }: Tools,
  grant: Grant,
): Promise<'revoked' | 'shared' | 'not_offered'> {
  const oauth = access.platforms[grant.platform]?.oauth;
  if (oauth?.revoke === undefined) {
    return 'not_offered';
  }
  const personId = await findPerson(oauth, grant);
  const { revokeReaches: reaches } = oauth;
  const isShared =
    reaches !== 'this_token' &&
    (await isGrantShared(database, {
      platform: grant.platform,
      reaches,
      personId,
      placeId: await findPlace(access, grant),
      exceptId: grant.recordId,
    }));
  if (isShared) {
    return 'shared';
  }
  await oauth.revoke({ tokens: grant.tokens, personId });
  return 'revoked';
}

type SignInTools = {
  access: Pick<ConnectionAccess, 'openTokens' | 'platforms'>;
  database: Pick<Database, 'select'>;
  log: ConnectionLog;
};

export async function revokeSignIn(
  { access, database, log }: SignInTools,
  signIn: SignIn,
): Promise<void> {
  const { accessToken, refreshToken } = access.openTokens(signIn);
  if (accessToken === undefined) {
    return;
  }
  try {
    await revokeGrant(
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
    );
  } catch (error) {
    if (!(error instanceof PlatformError)) {
      throw error;
    }
    log('warn', 'A platform did not take back a sign-in', { reason: error.message });
  }
}
