import { createHash, randomBytes } from 'node:crypto';
import type { OAuthClient, SignedInPerson, Tokens } from './oauth-client.ts';
import type { PlatformName } from './platform-error.ts';

export type StartedSignIn = {
  url: string;
  state: string;
  stateHash: string;
  codeVerifier: string | undefined;
};

export type SignInCallback =
  { outcome: 'code'; code: string } | { outcome: 'cancelled' } | { outcome: 'failed' };

export type FinishedSignIn =
  | { outcome: 'signed_in'; tokens: Tokens; person: SignedInPerson }
  | { outcome: 'missing_scopes'; tokens: Tokens; missingScopes: readonly string[] };

export const signInExpiresAfterMs = 10 * 60_000;
export const accountChoiceExpiresAfterMs = 30 * 60_000;

const cancelledErrors = new Set([
  'access_denied',
  'user_cancelled_authorize',
  'user_cancelled_login',
]);

export function buildRedirectUrl({ appUrl, platform }: { appUrl: string; platform: PlatformName }) {
  return new URL(`/connect/${platform}/callback`, appUrl).href;
}

export function hashState(state: string) {
  return createHash('sha256').update(state).digest('hex');
}

function createCodeChallenge(codeVerifier: string) {
  return createHash('sha256').update(codeVerifier).digest('base64url');
}

export function startSignIn({
  oauth,
  redirectUrl,
}: {
  oauth: OAuthClient;
  redirectUrl: string;
}): StartedSignIn {
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = oauth.usesPkce ? randomBytes(32).toString('base64url') : undefined;
  const url = oauth.buildSignInUrl({
    state,
    redirectUrl,
    codeChallenge: codeVerifier === undefined ? undefined : createCodeChallenge(codeVerifier),
  });
  return { url: url.href, state, stateHash: hashState(state), codeVerifier };
}

export function readSignInCallback({
  code,
  error,
}: {
  code: string | undefined;
  error: string | undefined;
}): SignInCallback {
  if (error) return { outcome: cancelledErrors.has(error) ? 'cancelled' : 'failed' };
  return code ? { outcome: 'code', code } : { outcome: 'failed' };
}

export async function finishSignIn({
  oauth,
  code,
  redirectUrl,
  codeVerifier,
}: {
  oauth: OAuthClient;
  code: string;
  redirectUrl: string;
  codeVerifier: string | undefined;
}): Promise<FinishedSignIn> {
  const tokens = await oauth.exchangeCode({ code, redirectUrl, codeVerifier });
  const missingScopes = oauth.requiredScopes.filter((scope) => !tokens.scopes.includes(scope));
  if (missingScopes.length > 0) return { outcome: 'missing_scopes', tokens, missingScopes };
  const person = await oauth.readPerson({ accessToken: tokens.accessToken });
  return { outcome: 'signed_in', tokens, person };
}
