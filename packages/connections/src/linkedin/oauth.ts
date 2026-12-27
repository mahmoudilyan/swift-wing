import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import { signInTimeoutMs } from '../http.ts';
import type { PlatformDependencies, Send } from '../http.ts';
import type { OAuthClient } from '../oauth-client.ts';
import type { LinkedinSettings } from '../platform-settings.ts';
import { readScopes, toTokens } from '../read-tokens.ts';

const requiredScopes = ['r_ads', 'rw_dmp_segments'];
const requestedScopes = ['openid', 'profile', ...requiredScopes];
const dayMs = 24 * 60 * 60_000;

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number(),
  refresh_token: z.string().min(1).optional(),
  refresh_token_expires_in: z.number().optional(),
  scope: z.string().optional(),
});

const personSchema = z.object({ sub: z.string().min(1), name: z.string().optional() });

export function createLinkedinOAuth({
  settings,
  dependencies,
  send,
}: {
  settings: LinkedinSettings;
  dependencies: PlatformDependencies;
  send: Send;
}): OAuthClient {
  async function requestTokens(
    operation: 'exchangeCode' | 'refresh',
    grant: Record<string, string>,
  ) {
    const { data } = await send({
      operation,
      method: 'POST',
      url: buildUrl(settings.loginUrl, '/oauth/v2/accessToken'),
      form: { ...grant, client_id: settings.clientId, client_secret: settings.clientSecret },
      timeoutMs: signInTimeoutMs,
      schema: tokenSchema,
    });
    const refreshToken = data.refresh_token ?? grant['refresh_token'];
    return toTokens({
      accessToken: data.access_token,
      refreshToken,
      expiresInSeconds: data.expires_in,
      signInEndsInSeconds:
        refreshToken === undefined ? data.expires_in : data.refresh_token_expires_in,
      scopes: readScopes(data.scope) ?? requestedScopes,
      now: dependencies.now(),
    });
  }

  return {
    usesPkce: false,
    requiredScopes,
    refreshAheadMs: dayMs,
    revoke: undefined,
    revokeReaches: 'this_token',
    buildSignInUrl: ({ state, redirectUrl }) =>
      buildUrl(settings.loginUrl, '/oauth/v2/authorization', {
        response_type: 'code',
        client_id: settings.clientId,
        redirect_uri: redirectUrl,
        state,
        scope: requestedScopes.join(' '),
      }),
    exchangeCode: ({ code, redirectUrl }) =>
      requestTokens('exchangeCode', {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUrl,
      }),
    refresh: ({ refreshToken }) =>
      requestTokens('refresh', { grant_type: 'refresh_token', refresh_token: refreshToken }),
    readPerson: async ({ accessToken }) => {
      const { data } = await send({
        operation: 'readPerson',
        url: buildUrl(settings.apiUrl, '/v2/userinfo'),
        accessToken,
        timeoutMs: signInTimeoutMs,
        schema: personSchema,
      });
      return { id: data.sub, name: data.name };
    },
  };
}
