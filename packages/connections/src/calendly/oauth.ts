import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import { signInTimeoutMs } from '../http.ts';
import type { PlatformDependencies, Send } from '../http.ts';
import { ignoreSignedOut } from '../ignore-missing.ts';
import type { OAuthClient, SignedInPerson } from '../oauth-client.ts';
import type { CalendlySettings } from '../platform-settings.ts';
import { readScopes, toTokens } from '../read-tokens.ts';

const scopes = ['users:read', 'scheduled_events:read', 'webhooks:write'];
const everyScopeOfTheApp = 'default';

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number(),
  scope: z.string().optional(),
});

function readGranted(scope: string | undefined) {
  const granted = readScopes(scope) ?? [];
  return granted.length === 0 || granted.includes(everyScopeOfTheApp) ? scopes : granted;
}

export function createCalendlyOAuth({
  settings,
  dependencies,
  send,
  readPerson,
}: {
  settings: CalendlySettings;
  dependencies: PlatformDependencies;
  send: Send;
  readPerson: (accessToken: string) => Promise<SignedInPerson>;
}): OAuthClient {
  const { clientId, clientSecret, loginUrl } = settings;
  const appKeys = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  async function requestTokens(
    operation: 'exchangeCode' | 'refresh',
    grant: Record<string, string | undefined>,
  ) {
    const { data } = await send({
      operation,
      method: 'POST',
      url: buildUrl(loginUrl, '/oauth/token'),
      headers: { authorization: `Basic ${appKeys}` },
      form: { ...grant, client_id: clientId },
      timeoutMs: signInTimeoutMs,
      schema: tokenSchema,
    });
    return toTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresInSeconds: data.expires_in,
      signInEndsInSeconds: undefined,
      scopes: readGranted(data.scope),
      now: dependencies.now(),
    });
  }

  async function revokeToken(token: string) {
    await ignoreSignedOut(
      send({
        operation: 'revoke',
        method: 'POST',
        url: buildUrl(loginUrl, '/oauth/revoke'),
        form: { client_id: clientId, client_secret: clientSecret, token },
        schema: z.unknown(),
      }),
    );
  }

  return {
    usesPkce: true,
    requiredScopes: scopes,
    refreshAheadMs: 5 * 60_000,
    revokeReaches: 'this_token',
    buildSignInUrl: ({ state, redirectUrl, codeChallenge }) =>
      buildUrl(loginUrl, '/oauth/authorize', {
        client_id: clientId,
        response_type: 'code',
        redirect_uri: redirectUrl,
        scope: scopes.join(' '),
        state,
        code_challenge_method: 'S256',
        code_challenge: codeChallenge,
      }),
    exchangeCode: ({ code, codeVerifier, redirectUrl }) =>
      requestTokens('exchangeCode', {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUrl,
        code_verifier: codeVerifier,
      }),
    refresh: ({ refreshToken }) =>
      requestTokens('refresh', { grant_type: 'refresh_token', refresh_token: refreshToken }),
    readPerson: ({ accessToken }) => readPerson(accessToken),
    revoke: async ({ tokens }) => {
      if (tokens.refreshToken !== undefined) await revokeToken(tokens.refreshToken);
      await revokeToken(tokens.accessToken);
    },
  };
}
