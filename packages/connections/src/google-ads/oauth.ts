import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import { signInTimeoutMs } from '../http.ts';
import type { PlatformDependencies, Send } from '../http.ts';
import { ignoreSignedOut } from '../ignore-missing.ts';
import type { OAuthClient } from '../oauth-client.ts';
import type { GoogleAdsSettings } from '../platform-settings.ts';
import { readScopes, toTokens } from '../read-tokens.ts';

const requiredScopes = [
  'https://www.googleapis.com/auth/datamanager',
  'https://www.googleapis.com/auth/adwords',
];
const requestedScopes = ['openid', 'email', 'profile', ...requiredScopes];

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number(),
  refresh_token: z.string().min(1).optional(),
  refresh_token_expires_in: z.number().optional(),
  scope: z.string().optional(),
});

const personSchema = z.object({
  sub: z.string().min(1),
  name: z.string().optional(),
  email: z.string().optional(),
});

export function createGoogleAdsOAuth({
  settings,
  dependencies,
  send,
}: {
  settings: GoogleAdsSettings;
  dependencies: PlatformDependencies;
  send: Send;
}): OAuthClient {
  async function requestTokens(
    operation: 'exchangeCode' | 'refresh',
    grant: Record<string, string | undefined>,
  ) {
    const { data } = await send({
      operation,
      method: 'POST',
      url: buildUrl(settings.tokenUrl, '/token'),
      form: { ...grant, client_id: settings.clientId, client_secret: settings.clientSecret },
      timeoutMs: signInTimeoutMs,
      schema: tokenSchema,
    });
    return toTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? grant['refresh_token'],
      expiresInSeconds: data.expires_in,
      signInEndsInSeconds: data.refresh_token_expires_in,
      scopes: readScopes(data.scope) ?? requestedScopes,
      now: dependencies.now(),
    });
  }

  return {
    usesPkce: true,
    requiredScopes,
    refreshAheadMs: 5 * 60_000,
    revokeReaches: 'same_person',
    buildSignInUrl: ({ state, redirectUrl, codeChallenge }) =>
      buildUrl(settings.loginUrl, '/o/oauth2/v2/auth', {
        client_id: settings.clientId,
        redirect_uri: redirectUrl,
        response_type: 'code',
        scope: requestedScopes.join(' '),
        state,
        access_type: 'offline',
        prompt: 'consent',
        code_challenge: codeChallenge,
        code_challenge_method: codeChallenge === undefined ? undefined : 'S256',
      }),
    exchangeCode: ({ code, redirectUrl, codeVerifier }) =>
      requestTokens('exchangeCode', {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUrl,
        code_verifier: codeVerifier,
      }),
    refresh: ({ refreshToken }) =>
      requestTokens('refresh', { grant_type: 'refresh_token', refresh_token: refreshToken }),
    readPerson: async ({ accessToken }) => {
      const { data } = await send({
        operation: 'readPerson',
        url: buildUrl(settings.userUrl, '/v1/userinfo'),
        accessToken,
        timeoutMs: signInTimeoutMs,
        schema: personSchema,
      });
      return { id: data.sub, name: data.name ?? data.email };
    },
    revoke: ({ tokens }) =>
      ignoreSignedOut(
        send({
          operation: 'revoke',
          method: 'POST',
          url: buildUrl(settings.tokenUrl, '/revoke'),
          form: { token: tokens.refreshToken ?? tokens.accessToken },
          schema: z.unknown(),
        }),
      ),
  };
}
