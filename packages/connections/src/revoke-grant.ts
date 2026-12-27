import { isGrantShared } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { ConnectionAccess } from './connection-access.ts';
import type { OAuthClient, Tokens } from './oauth-client.ts';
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
