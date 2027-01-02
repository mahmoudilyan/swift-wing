import { z } from 'zod';
import type { AdAccountAccess, AudienceRequests, MatchDetails } from '../ad-platform.ts';
import { buildUrl } from '../build-url.ts';
import type { PlatformDependencies, Send } from '../http.ts';
import { PlatformError } from '../platform-error.ts';
import type { GoogleAdsSettings } from '../platform-settings.ts';
import { listGoogleAccounts } from './list-accounts.ts';

export const minimumPeople = 100;

const accountType = 'GOOGLE_ADS';
const membershipDuration = `${540 * 24 * 60 * 60}s`;
const hashPattern = /^[0-9a-f]{64}$/;
const tooNewReason = 'PROCESSING_ERROR_REASON_DESTINATION_TOO_RECENTLY_CREATED';

const listSchema = z.object({
  id: z.string().min(1),
  integrationCode: z.string().optional(),
  ingestedUserListInfo: z
    .object({
      contactIdInfo: z.object({ matchRatePercentage: z.number().optional() }).optional(),
    })
    .optional(),
});

const listsSchema = z.object({ userLists: z.array(listSchema).default([]) });

const sentSchema = z.object({ requestId: z.string().min(1) });

const requestStatusSchema = z.object({
  requestStatusPerDestination: z.array(
    z.object({
      requestStatus: z.string(),
      errorInfo: z
        .object({
          errorCounts: z
            .array(z.object({ reason: z.string(), recordCount: z.coerce.number().default(0) }))
            .default([]),
        })
        .optional(),
    }),
  ),
});

type RequestStatus = z.output<typeof requestStatusSchema>['requestStatusPerDestination'][number];

function toMember(person: MatchDetails) {
  return {
    userData: {
      userIdentifiers: [
        ...(person.emailHash ? [{ emailAddress: person.emailHash }] : []),
        ...(person.phoneHash ? [{ phoneNumber: person.phoneHash }] : []),
      ],
    },
  };
}

const granted = { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' };

function toNewMember(person: MatchDetails) {
  return {
    ...toMember(person),
    ...(person.agreedOn === undefined ? {} : { consent: granted }),
  };
}

function isSendable({ emailHash, phoneHash }: MatchDetails) {
  const hashes = [emailHash, phoneHash].filter((hash) => hash !== undefined);
  return hashes.length > 0 && hashes.every((hash) => hashPattern.test(hash));
}

function isDone({ requestStatus }: RequestStatus) {
  return requestStatus === 'SUCCESS' || requestStatus === 'PARTIAL_SUCCESS';
}

function listErrors(statuses: readonly RequestStatus[]) {
  return statuses.flatMap((status) => status.errorInfo?.errorCounts ?? []);
}

export function createGoogleAdsRequests({
  settings,
  dependencies,
  send,
}: {
  settings: GoogleAdsSettings;
  dependencies: PlatformDependencies;
  send: Send;
}): AudienceRequests {
  function url(path: string, query?: Record<string, string>) {
    return buildUrl(settings.dataManagerUrl, `/v1${path}`, query);
  }

  function listsUrl({ accountId }: AdAccountAccess, path = '', query?: Record<string, string>) {
    const account = `/accountTypes/${accountType}/accounts/${encodeURIComponent(accountId)}`;
    return url(`${account}/userLists${path}`, query);
  }

  function listHeaders({ loginAccountId }: AdAccountAccess): Record<string, string> {
    return loginAccountId === undefined
      ? {}
      : { 'login-account': `accountTypes/${accountType}/accounts/${loginAccountId}` };
  }

  function toDestination({ accountId, loginAccountId }: AdAccountAccess, audienceId: string) {
    return {
      operatingAccount: { accountType, accountId },
      loginAccount:
        loginAccountId === undefined ? undefined : { accountType, accountId: loginAccountId },
      productDestinationId: audienceId,
    };
  }

  async function withFreeName<Result>(
    name: string,
    marker: string,
    call: (displayName: string) => Promise<Result>,
  ) {
    try {
      return await call(name);
    } catch (error) {
      const isTaken =
        error instanceof PlatformError && error.platformCode === 'DISPLAY_NAME_ALREADY_USED';
      if (!isTaken) throw error;
      return call(`${name} (Swiftwing ${marker.slice(0, 4)})`);
    }
  }

  async function readRequestStatus(accessToken: string, requestId: string) {
    const operation = 'readResult';
    try {
      const { data } = await send({
        operation,
        url: url('/requestStatus:retrieve', { requestId }),
        accessToken,
        schema: requestStatusSchema,
      });
      return data.requestStatusPerDestination;
    } catch (error) {
      const isForgotten =
        error instanceof PlatformError && error.platformCode === 'REQUEST_TOO_OLD';
      if (!isForgotten) throw error;
      return [];
    }
  }

  async function readRequests(
    accessToken: string,
    requestIds: readonly string[],
  ): Promise<'done' | 'expired' | 'waiting'> {
    const statuses: RequestStatus[] = [];
    for (const requestId of requestIds) {
      statuses.push(...(await readRequestStatus(accessToken, requestId)));
    }
    const errors = listErrors(statuses);
    if (errors.some(({ reason }) => reason === tooNewReason)) return 'expired';
    if (statuses.some(({ requestStatus }) => requestStatus === 'FAILED')) {
      throw new PlatformError({
        kind: 'refused',
        platform: 'google_ads',
        operation: 'readResult',
        platformCode: errors[0]?.reason ?? 'FAILED',
      });
    }
    if (!statuses.every(isDone)) return 'waiting';
    for (const { reason, recordCount } of errors) {
      dependencies.report?.({
        platform: 'google_ads',
        operation: 'readResult',
        event: 'entries_refused',
        count: recordCount,
        platformCode: reason,
      });
    }
    return 'done';
  }

  return {
    listAccounts: ({ accessToken }) => listGoogleAccounts({ settings, send, accessToken }),

    findAudience: async ({ reference, ...access }) => {
      const { data } = await send({
        operation: 'findAudience',
        url: listsUrl(access, '', { filter: `integration_code = ${JSON.stringify(reference)}` }),
        accessToken: access.accessToken,
        headers: listHeaders(access),
        schema: listsSchema,
      });
      return data.userLists.find(({ integrationCode }) => integrationCode === reference)?.id;
    },

    createAudience: ({ reference, name, ...access }) =>
      withFreeName(name, reference, async (displayName) => {
        const { data } = await send({
          operation: 'createAudience',
          method: 'POST',
          url: listsUrl(access),
          accessToken: access.accessToken,
          headers: listHeaders(access),
          json: {
            displayName,
            description: 'Kept up to date by Swiftwing',
            integrationCode: reference,
            membershipDuration,
            ingestedUserListInfo: {
              uploadKeyTypes: ['CONTACT_ID'],
              contactIdInfo: { dataSourceType: 'DATA_SOURCE_TYPE_FIRST_PARTY' },
            },
          },
          schema: listSchema,
        });
        return data.id;
      }),

    renameAudience: ({ audienceId, name, ...access }) =>
      withFreeName(name, audienceId.slice(-4), async (displayName) => {
        await send({
          operation: 'renameAudience',
          method: 'PATCH',
          url: listsUrl(access, `/${encodeURIComponent(audienceId)}`, {
            updateMask: 'displayName',
          }),
          accessToken: access.accessToken,
          headers: listHeaders(access),
          json: { displayName },
          schema: z.unknown(),
        });
      }),

    deleteAudience: async ({ audienceId, ...access }) => {
      await send({
        operation: 'deleteAudience',
        method: 'DELETE',
        url: listsUrl(access, `/${encodeURIComponent(audienceId)}`),
        accessToken: access.accessToken,
        headers: listHeaders(access),
        schema: z.unknown(),
      });
    },

    sendPeople: async (action, { audienceId, people, ...access }) => {
      const sendable = people.filter(isSendable);
      const refusedMemberIds = people
        .filter((person) => !isSendable(person))
        .map(({ memberId }) => memberId);
      if (sendable.length === 0) return { refusedMemberIds, requestId: undefined };
      const terms =
        action === 'add'
          ? { termsOfService: { customerMatchTermsOfServiceStatus: 'ACCEPTED' } }
          : {};
      const { data } = await send({
        operation: `${action}People`,
        method: 'POST',
        url: url(`/audienceMembers:${action === 'add' ? 'ingest' : 'remove'}`),
        accessToken: access.accessToken,
        json: {
          destinations: [toDestination(access, audienceId)],
          audienceMembers: sendable.map(action === 'add' ? toNewMember : toMember),
          encoding: 'HEX',
          ...terms,
        },
        schema: sentSchema,
      });
      return { refusedMemberIds, requestId: data.requestId };
    },

    readResult: async ({ audienceId, requestIds, usableCount, ...access }) => {
      const progress = await readRequests(access.accessToken, requestIds);
      if (progress !== 'done') return { status: progress };
      const { data } = await send({
        operation: 'readResult',
        url: listsUrl(access, `/${encodeURIComponent(audienceId)}`),
        accessToken: access.accessToken,
        headers: listHeaders(access),
        schema: listSchema,
      });
      const rate = data.ingestedUserListInfo?.contactIdInfo?.matchRatePercentage;
      if (rate === undefined) return { status: 'waiting' };
      const matchedCount = Math.floor((rate * usableCount) / 100);
      return {
        status: matchedCount < minimumPeople ? 'too_small' : 'ready',
        matchedCount,
        isExact: false,
      };
    },
  };
}
