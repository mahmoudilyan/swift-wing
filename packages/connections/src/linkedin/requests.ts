import { z } from 'zod';
import type { AdAccount, AudienceRequests, MatchDetails } from '../ad-platform.ts';
import { buildUrl } from '../build-url.ts';
import type { Send } from '../http.ts';
import { PlatformError } from '../platform-error.ts';
import type { PlatformErrorKind } from '../platform-error.ts';
import type { LinkedinSettings } from '../platform-settings.ts';

const accountPrefix = 'urn:li:sponsoredAccount:';
export const minimumPeople = 300;
const notInAudience = 404;

const accountUsersSchema = z.object({
  elements: z.array(z.object({ account: z.string(), role: z.string() })),
  paging: z.object({ total: z.number().optional() }).optional(),
});

const accountsSchema = z.object({
  elements: z.array(
    z.object({
      id: z.union([z.number(), z.string()]).transform(String),
      name: z.string().optional(),
      currency: z.string(),
      test: z.boolean().optional(),
    }),
  ),
  metadata: z.object({ nextPageToken: z.string().optional() }).optional(),
});

const segmentsSchema = z.object({
  elements: z.array(
    z.object({
      id: z.union([z.number(), z.string()]).transform(String),
      sourceSegmentId: z.string().optional(),
    }),
  ),
});

const sentSchema = z.object({ elements: z.array(z.object({ status: z.number() })) });

const destinationSchema = z.object({
  status: z.string(),
  audienceSize: z.number().optional(),
});

function toUser(action: 'add' | 'remove', person: MatchDetails) {
  return {
    action: action === 'add' ? 'ADD' : 'REMOVE',
    userIds: person.emailHash ? [{ idType: 'SHA256_EMAIL', idValue: person.emailHash }] : undefined,
    firstName: person.firstName,
    lastName: person.lastName,
    title: person.jobTitle,
    company: person.company,
    country: person.countryCode,
  };
}

function readUnusable(role: string | undefined, isTest: boolean): AdAccount['unusable'] {
  if (isTest) return 'test';
  return role === undefined || role === 'VIEWER' ? 'view_only' : undefined;
}

export function createLinkedinRequests({
  settings,
  send,
}: {
  settings: LinkedinSettings;
  send: Send;
}): AudienceRequests {
  const headers = {
    'linkedin-version': settings.apiVersion,
    'x-restli-protocol-version': '2.0.0',
  };

  function url(path: string) {
    return buildUrl(settings.apiUrl, `/rest${path}`);
  }

  function audienceUrl(audienceId: string, path = '') {
    return url(`/dmpSegments/${encodeURIComponent(audienceId)}${path}`);
  }

  function fail(operation: string, kind: PlatformErrorKind, platformCode: string) {
    return new PlatformError({ kind, platform: 'linkedin', operation, platformCode });
  }

  async function readRoles(accessToken: string) {
    const roles = new Map<string, string>();
    for (let start = 0; ;) {
      const { data } = await send({
        operation: 'listAccounts',
        url: url(`/adAccountUsers?q=authenticatedUser${start > 0 ? `&start=${start}` : ''}`),
        accessToken,
        headers,
        schema: accountUsersSchema,
      });
      for (const { account, role } of data.elements) {
        roles.set(account.slice(accountPrefix.length), role);
      }
      start += data.elements.length;
      if (data.elements.length === 0 || start >= (data.paging?.total ?? start)) return roles;
    }
  }

  return {
    listAccounts: async ({ accessToken }) => {
      const roles = await readRoles(accessToken);
      const accounts: AdAccount[] = [];
      let pageToken: string | undefined;
      do {
        const page = pageToken === undefined ? '' : `&pageToken=${encodeURIComponent(pageToken)}`;
        const { data } = await send({
          operation: 'listAccounts',
          url: url(
            `/adAccounts?q=search&search=(status:(values:List(ACTIVE)))&pageSize=1000${page}`,
          ),
          accessToken,
          headers,
          schema: accountsSchema,
        });
        for (const { id, name, currency, test } of data.elements) {
          accounts.push({
            id,
            name: name ?? id,
            currency,
            loginAccountId: undefined,
            unusable: readUnusable(roles.get(id), test === true),
          });
        }
        pageToken = data.metadata?.nextPageToken;
      } while (pageToken !== undefined);
      return accounts;
    },

    findAudience: async ({ accessToken, accountId, reference }) => {
      const account = `${accountPrefix}${accountId}`;
      const { data } = await send({
        operation: 'findAudience',
        url: url(
          `/dmpSegments?q=account&account=${account}&sourcePlatform=PARTNER_API&sourceSegmentId=${encodeURIComponent(reference)}`,
        ),
        accessToken,
        headers,
        schema: segmentsSchema,
      });
      return data.elements.find(({ sourceSegmentId }) => sourceSegmentId === reference)?.id;
    },

    createAudience: async ({ accessToken, accountId, reference, name }) => {
      const operation = 'createAudience';
      const answer = await send({
        operation,
        method: 'POST',
        url: url('/dmpSegments'),
        accessToken,
        headers,
        json: {
          name,
          sourcePlatform: 'PARTNER_API',
          sourceSegmentId: reference,
          account: `${accountPrefix}${accountId}`,
          type: 'USER',
          destinations: [{ destination: 'LINKEDIN' }],
        },
        schema: z.unknown(),
      });
      const id = answer.headers.get('x-restli-id');
      if (id) return id;
      throw fail(operation, 'temporary', 'unexpected_answer');
    },

    renameAudience: async ({ accessToken, audienceId, name }) => {
      await send({
        operation: 'renameAudience',
        method: 'POST',
        url: audienceUrl(audienceId),
        accessToken,
        headers,
        json: { patch: { $set: { name } } },
        schema: z.unknown(),
      });
    },

    deleteAudience: async ({ accessToken, audienceId }) => {
      await send({
        operation: 'deleteAudience',
        method: 'DELETE',
        url: audienceUrl(audienceId),
        accessToken,
        headers,
        schema: z.unknown(),
      });
    },

    sendPeople: async (action, { accessToken, audienceId, people }) => {
      const operation = `${action}People`;
      const { data } = await send({
        operation,
        method: 'POST',
        url: audienceUrl(audienceId, '/users'),
        accessToken,
        headers: { ...headers, 'x-restli-method': 'BATCH_CREATE' },
        json: { elements: people.map((person) => toUser(action, person)) },
        schema: sentSchema,
      });
      const isIncomplete =
        data.elements.length !== people.length || data.elements.some(({ status }) => status >= 429);
      if (isIncomplete) throw fail(operation, 'temporary', 'incomplete_answer');
      const isRefused = (status = 0) =>
        status >= 400 && !(action === 'remove' && status === notInAudience);
      return {
        refusedMemberIds: people.flatMap((person, index) =>
          isRefused(data.elements[index]?.status) ? [person.memberId] : [],
        ),
        requestId: undefined,
      };
    },

    readResult: async ({ accessToken, audienceId }) => {
      const operation = 'readResult';
      const { data } = await send({
        operation,
        url: audienceUrl(audienceId, '/destinations/LINKEDIN'),
        accessToken,
        headers,
        schema: destinationSchema,
      });
      if (data.status === 'FAILED') throw fail(operation, 'refused', data.status);
      if (data.status === 'EXPIRED' || data.status === 'ARCHIVED') return { status: 'expired' };
      if (data.status !== 'READY' || data.audienceSize === undefined) return { status: 'waiting' };
      return {
        status: data.audienceSize < minimumPeople ? 'too_small' : 'ready',
        matchedCount: data.audienceSize,
        isExact: true,
      };
    },
  };
}
