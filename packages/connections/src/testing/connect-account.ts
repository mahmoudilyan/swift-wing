import { randomUUID } from 'node:crypto';
import { claimSignIn, createSignIn, saveConnection } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { isAdPlatform } from '@swift-wing/shared';
import type { ConnectionAccess } from '../connection-access.ts';
import type { PlatformName } from '../platform-error.ts';
import { buildRedirectUrl, finishSignIn, signInExpiresAfterMs, startSignIn } from '../sign-in.ts';
import { approveSignIn } from './approve-sign-in.ts';

async function readFirstPlace(
  access: ConnectionAccess,
  {
    platform,
    accessToken,
    personId,
  }: Record<'accessToken' | 'personId', string> & {
    platform: PlatformName;
  },
) {
  if (!isAdPlatform(platform)) {
    const place = await access.platforms[platform]?.readPlace({ accessToken });
    return place && { ...place, currency: undefined, loginAccountId: undefined };
  }
  const accounts = await access.platforms[platform]?.listAccounts({ accessToken, personId });
  return accounts?.find(({ unusable }) => unusable === undefined);
}

export async function connectAccount({
  database,
  access,
  workspaceId,
  platform,
  account,
}: {
  database: Database;
  access: ConnectionAccess;
  workspaceId: string;
  platform: PlatformName;
  account?: { id: string; name: string };
}): Promise<string> {
  const oauth = access.platforms[platform]?.oauth;
  if (oauth === undefined) throw new Error(`${platform} is not set up`);
  const at = access.now();
  const redirectUrl = buildRedirectUrl({ appUrl: access.appUrl ?? '', platform });
  const { url, stateHash, codeVerifier } = startSignIn({ oauth, redirectUrl });
  const owner = { workspaceId, userId: `user_${randomUUID()}` };
  const signInId = await createSignIn(database, {
    ...owner,
    platform,
    stateHash,
    returnTo: '/settings/integrations',
    at,
    expiresAt: new Date(at.getTime() + signInExpiresAfterMs),
    sealVerifier: () => null,
  });
  await claimSignIn(database, { ...owner, platform, stateHash, at });
  const { code } = await approveSignIn(url);
  const finished = await finishSignIn({ oauth, code: code ?? '', redirectUrl, codeVerifier });
  if (finished.outcome !== 'signed_in' || signInId === undefined) throw new Error('Not signed in');
  const { tokens, person } = finished;
  const place = await readFirstPlace(access, {
    platform,
    accessToken: tokens.accessToken,
    personId: person.id,
  });
  if (place === undefined) throw new Error('The fake platform has no account');
  const saved = await saveConnection(database, {
    ...tokens,
    workspaceId,
    platform,
    signInId,
    account: { ...place, ...account },
    person,
    connectedBy: owner.userId,
    mayReplace: true,
    seal: (recordId) => access.sealTokens(tokens, { workspaceId, recordId }),
  });
  if (saved.status !== 'saved') throw new Error(`The connection was not saved: ${saved.status}`);
  return saved.connectionId;
}
