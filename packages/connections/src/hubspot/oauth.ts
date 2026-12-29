import { hubspotCompaniesScope } from '@swift-wing/shared';
import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import { signInTimeoutMs } from '../http.ts';
import type { PlatformDependencies, Send } from '../http.ts';
import { ignoreSignedOut } from '../ignore-missing.ts';
import type { ConnectedPlace, OAuthClient } from '../oauth-client.ts';
import { PlatformError } from '../platform-error.ts';
import type { HubspotSettings } from '../platform-settings.ts';
import { toTokens } from '../read-tokens.ts';

const scopes = [
  'oauth',
  'crm.objects.contacts.read',
  'crm.objects.contacts.write',
  'crm.schemas.contacts.read',
];
const optionalScopes = [hubspotCompaniesScope];

const oauthPath = '/oauth/2026-09/token';

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number(),
  scopes: z.array(z.string()).optional(),
});

const inspectionSchema = z.union([
  z.object({ active: z.literal(false) }),
  z.object({
    active: z.literal(true).default(true),
    hub_id: z.number(),
    hub_domain: z.string().optional(),
    user_id: z.number(),
    scopes: z.array(z.string()).optional(),
  }),
]);

export function createHubspotOAuth({
  settings,
  dependencies,
  send,
}: {
  settings: HubspotSettings;
  dependencies: PlatformDependencies;
  send: Send;
}): { oauth: OAuthClient; readPlace: (accessToken: string) => Promise<ConnectedPlace> } {
  const appKeys = { client_id: settings.clientId, client_secret: settings.clientSecret };

  async function requestTokens(
    operation: 'exchangeCode' | 'refresh',
    grant: Record<string, string>,
  ) {
    const { data } = await send({
      operation,
      method: 'POST',
      url: buildUrl(settings.tokenUrl, oauthPath),
      form: { ...grant, ...appKeys },
      timeoutMs: signInTimeoutMs,
      schema: tokenSchema,
    });
    const accessToken = data.access_token;
    const granted = data.scopes ?? (await inspectToken(operation, accessToken)).scopes;
    return toTokens({
      accessToken,
      refreshToken: data.refresh_token,
      expiresInSeconds: data.expires_in,
      signInEndsInSeconds: undefined,
      scopes: granted ?? scopes,
      now: dependencies.now(),
    });
  }

  async function inspectToken(operation: string, accessToken: string) {
    const { data } = await send({
      operation,
      method: 'POST',
      url: buildUrl(settings.apiUrl, `${oauthPath}/introspect`),
      form: { ...appKeys, token_type_hint: 'access_token', token: accessToken },
      timeoutMs: signInTimeoutMs,
      schema: inspectionSchema,
    });
    if (!data.active) {
      throw new PlatformError({ kind: 'signed_out', platform: 'hubspot', operation });
    }
    return data;
  }

  const oauth: OAuthClient = {
    usesPkce: false,
    requiredScopes: scopes,
    refreshAheadMs: 5 * 60_000,
    revokeReaches: 'this_token',
    buildSignInUrl: ({ state, redirectUrl }) =>
      buildUrl(settings.loginUrl, '/oauth/authorize', {
        client_id: settings.clientId,
        redirect_uri: redirectUrl,
        scope: scopes.join(' '),
        optional_scope: optionalScopes.join(' '),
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
      const person = await inspectToken('readPerson', accessToken);
      return { id: person.user_id.toString(), name: undefined };
    },
    revoke: async ({ tokens }) => {
      if (tokens.refreshToken === undefined) return;
      await ignoreSignedOut(
        send({
          operation: 'revoke',
          method: 'POST',
          url: buildUrl(settings.apiUrl, `${oauthPath}/revoke`),
          form: { ...appKeys, token_type_hint: 'refresh_token', token: tokens.refreshToken },
          schema: z.unknown(),
        }),
      );
    },
  };

  return {
    oauth,
    readPlace: async (accessToken) => {
      const place = await inspectToken('readPlace', accessToken);
      const id = place.hub_id.toString();
      return { id, name: place.hub_domain ?? id };
    },
  };
}
