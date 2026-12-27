import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import { signInTimeoutMs } from '../http.ts';
import type { PlatformDependencies, Send } from '../http.ts';
import { ignoreSignedOut } from '../ignore-missing.ts';
import type { OAuthClient, Tokens } from '../oauth-client.ts';
import { PlatformError } from '../platform-error.ts';
import type { MetaSettings } from '../platform-settings.ts';
import { toTokens } from '../read-tokens.ts';
import { createAppSecretProof, metaApiVersion } from './app-secret-proof.ts';

const requiredScopes = ['ads_management'];

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().optional(),
});

const inspectionSchema = z.object({
  data: z.object({
    type: z.string().optional(),
    expires_at: z.number().optional(),
    is_valid: z.boolean(),
    scopes: z.array(z.string()).optional(),
  }),
});

const personSchema = z.object({ id: z.string().min(1), name: z.string().optional() });

export function createMetaOAuth({
  settings,
  dependencies,
  send,
}: {
  settings: MetaSettings;
  dependencies: PlatformDependencies;
  send: Send;
}): OAuthClient {
  const appToken = `${settings.clientId}|${settings.clientSecret}`;

  function url(path: string, query: Record<string, string>) {
    return buildUrl(settings.apiUrl, `/${metaApiVersion}${path}`, query);
  }

  function personUrl(path: string, accessToken: string, query: Record<string, string>) {
    const proof = createAppSecretProof({ accessToken, appSecret: settings.clientSecret });
    return url(path, { ...query, appsecret_proof: proof });
  }

  async function requestToken(query: Record<string, string>) {
    const { data } = await send({
      operation: 'exchangeCode',
      url: url('/oauth/access_token', {
        ...query,
        client_id: settings.clientId,
        client_secret: settings.clientSecret,
      }),
      timeoutMs: signInTimeoutMs,
      schema: tokenSchema,
    });
    return data;
  }

  async function inspectToken(accessToken: string) {
    const { data } = await send({
      operation: 'exchangeCode',
      url: personUrl('/debug_token', appToken, { input_token: accessToken }),
      accessToken: appToken,
      timeoutMs: signInTimeoutMs,
      schema: inspectionSchema,
    });
    return data.data;
  }

  function secondsUntil(epochSeconds: number | undefined) {
    if (!epochSeconds) return undefined;
    return epochSeconds - Math.floor(dependencies.now().getTime() / 1000);
  }

  async function exchangeCode(code: string, redirectUrl: string): Promise<Tokens> {
    const first = await requestToken({ code, redirect_uri: redirectUrl });
    const inspected = await inspectToken(first.access_token);
    const isShortLived = inspected.type === 'USER' && inspected.expires_at !== 0;
    const token = isShortLived
      ? await requestToken({
          grant_type: 'fb_exchange_token',
          fb_exchange_token: first.access_token,
        })
      : { access_token: first.access_token, expires_in: secondsUntil(inspected.expires_at) };
    return toTokens({
      accessToken: token.access_token,
      refreshToken: undefined,
      expiresInSeconds: token.expires_in,
      signInEndsInSeconds: token.expires_in,
      scopes: inspected.scopes ?? [],
      now: dependencies.now(),
    });
  }

  return {
    usesPkce: false,
    requiredScopes,
    refreshAheadMs: 5 * 60_000,
    revokeReaches: 'same_person',
    buildSignInUrl: ({ state, redirectUrl }) =>
      buildUrl(settings.loginUrl, `/${metaApiVersion}/dialog/oauth`, {
        client_id: settings.clientId,
        redirect_uri: redirectUrl,
        state,
        response_type: 'code',
        ...(settings.loginConfigId === undefined
          ? { scope: requiredScopes.join(',') }
          : { config_id: settings.loginConfigId, override_default_response_type: 'true' }),
      }),
    exchangeCode: ({ code, redirectUrl }) => exchangeCode(code, redirectUrl),
    refresh: () =>
      Promise.reject(
        new PlatformError({ kind: 'signed_out', platform: 'meta', operation: 'refresh' }),
      ),
    readPerson: async ({ accessToken }) => {
      const { data } = await send({
        operation: 'readPerson',
        url: personUrl('/me', accessToken, { fields: 'id,name' }),
        accessToken,
        timeoutMs: signInTimeoutMs,
        schema: personSchema,
      });
      return { id: data.id, name: data.name };
    },
    revoke: ({ tokens, personId }) =>
      ignoreSignedOut(
        send({
          operation: 'revoke',
          method: 'DELETE',
          url: personUrl(`/${encodeURIComponent(personId)}/permissions`, tokens.accessToken, {}),
          accessToken: tokens.accessToken,
          schema: z.unknown(),
        }),
      ),
  };
}
