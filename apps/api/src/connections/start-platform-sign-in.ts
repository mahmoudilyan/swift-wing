import { buildRedirectUrl, signInExpiresAfterMs, startSignIn } from '@swift-wing/connections';
import type { ConnectionAccess } from '@swift-wing/connections';
import { createSignIn } from '@swift-wing/database';
import type { SignInOwner } from '@swift-wing/database';
import type { Platform } from '@swift-wing/shared';
import type { ConnectionOptions } from './connection-options.ts';
import { refuseSignIn, requirePlatform } from './connection-refusals.ts';

const verifierColumn = 'code_verifier';

export function readVerifier(
  { vault }: ConnectionAccess,
  {
    id,
    workspaceId,
    codeVerifier,
  }: { id: string; workspaceId: string; codeVerifier: string | null },
) {
  return codeVerifier === null
    ? undefined
    : vault?.open(codeVerifier, { workspaceId, recordId: id, column: verifierColumn });
}

export function readRedirectUrl({ appUrl = '' }: ConnectionAccess, platform: Platform) {
  return buildRedirectUrl({ appUrl, platform });
}

export async function startPlatformSignIn(
  { access, database }: Pick<ConnectionOptions, 'access' | 'database'>,
  { workspaceId, ...request }: SignInOwner & { platform: Platform; returnTo: string },
): Promise<{ signInId: string; url: string }> {
  const { platform } = request;
  const { oauth } = requirePlatform(access, platform);
  const { url, stateHash, codeVerifier } = startSignIn({
    oauth,
    redirectUrl: readRedirectUrl(access, platform),
  });
  const at = access.now();
  const signInId = await createSignIn(database, {
    ...request,
    workspaceId,
    stateHash,
    at,
    expiresAt: new Date(at.getTime() + signInExpiresAfterMs),
    sealVerifier: (recordId) =>
      codeVerifier === undefined
        ? null
        : (access.vault?.seal(codeVerifier, { workspaceId, recordId, column: verifierColumn }) ??
          null),
  });
  if (signInId === undefined) {
    throw refuseSignIn({ status: 429, platform, problem: 'too_many_sign_ins' });
  }
  return { signInId, url };
}
