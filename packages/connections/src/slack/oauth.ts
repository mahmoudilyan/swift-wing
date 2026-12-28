import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import { signInTimeoutMs } from '../http.ts';
import type { PlatformDependencies, Send } from '../http.ts';
import { ignoreSignedOut } from '../ignore-missing.ts';
import type { ConnectedPlace, OAuthClient, Tokens } from '../oauth-client.ts';
import { PlatformError } from '../platform-error.ts';
import type { SlackSettings } from '../platform-settings.ts';
import { readScopes, toTokens } from '../read-tokens.ts';

const scopes = ['chat:write', 'chat:write.public', 'channels:read', 'groups:read'];

const tokenSchema = z.object({
  ok: z.literal(true),
  access_token: z.string().min(1),
  scope: z.string().optional(),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().optional(),
});

const identitySchema = z.object({
  ok: z.literal(true),
  team_id: z.string().min(1),
  team: z.string().optional(),
  user_id: z.string().min(1),
  user: z.string().optional(),
});

const revokedSchema = z.object({ ok: z.literal(true) });

export function createSlackOAuth({
  settings,
  dependencies,
  send,
}: {
  settings: SlackSettings;
  dependencies: PlatformDependencies;
  send: Send;
}): { oauth: OAuthClient; readPlace: (accessToken: string) => Promise<ConnectedPlace> } {
  async function requestTokens(
    operation: 'exchangeCode' | 'refresh',
    grant: Record<string, string>,
  ) {
    const { data } = await send({
      operation,
      method: 'POST',
      url: buildUrl(settings.url, '/api/oauth.v2.access'),
      form: { ...grant, client_id: settings.clientId, client_secret: settings.clientSecret },
      timeoutMs: signInTimeoutMs,
      schema: tokenSchema,
    });
    return toTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresInSeconds: data.expires_in,
      signInEndsInSeconds: undefined,
      scopes: readScopes(data.scope) ?? scopes,
      now: dependencies.now(),
    });
  }

  async function readIdentity(operation: string, accessToken: string) {
    const { data } = await send({
      operation,
      method: 'POST',
      url: buildUrl(settings.url, '/api/auth.test'),
      accessToken,
      timeoutMs: signInTimeoutMs,
      schema: identitySchema,
    });
    return data;
  }

  async function revokeToken(accessToken: string) {
    await send({
      operation: 'revoke',
      method: 'POST',
      url: buildUrl(settings.url, '/api/auth.revoke'),
      accessToken,
      schema: revokedSchema,
    });
  }

  async function revoke({ accessToken, refreshToken }: Tokens) {
    try {
      await revokeToken(accessToken);
    } catch (error) {
      const canRenew =
        error instanceof PlatformError &&
        error.platformCode === 'token_expired' &&
        refreshToken !== undefined;
      if (!canRenew) throw error;
      const renewed = await requestTokens('refresh', {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      });
      await revokeToken(renewed.accessToken);
    }
  }

  return {
    oauth: {
      usesPkce: false,
      requiredScopes: scopes,
      refreshAheadMs: 5 * 60_000,
      revokeReaches: 'same_place',
      buildSignInUrl: ({ state, redirectUrl }) =>
        buildUrl(settings.url, '/oauth/v2/authorize', {
          client_id: settings.clientId,
          scope: scopes.join(','),
          redirect_uri: redirectUrl,
          state,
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
        const { user_id: id, user: name } = await readIdentity('readPerson', accessToken);
        return { id, name };
      },
      revoke: ({ tokens }) => ignoreSignedOut(revoke(tokens)),
    },
    readPlace: async (accessToken) => {
      const { team_id: id, team } = await readIdentity('readPlace', accessToken);
      return { id, name: team ?? id };
    },
  };
}
