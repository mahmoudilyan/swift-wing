import { z } from 'zod';
import type { AdAccount, AudienceRequests, MatchDetails } from '../ad-platform.ts';
import { buildUrl } from '../build-url.ts';
import type { PlatformDependencies, PlatformRequest, Send } from '../http.ts';
import { PlatformError } from '../platform-error.ts';
import type { MetaSettings } from '../platform-settings.ts';
import { createAppSecretProof, metaApiVersion } from './app-secret-proof.ts';

const openStatus = 1;
const stillMatching = 441;
const flagged = 471;

const pagingSchema = z
  .object({
    cursors: z.object({ after: z.string().optional() }).optional(),
    next: z.string().optional(),
  })
  .optional();

const acceptedTermsSchema = z.record(z.string(), z.number()).optional();

const accountsSchema = z.object({
  data: z.array(
    z.object({
      account_id: z.string(),
      name: z.string().optional(),
      currency: z.string(),
      account_status: z.number(),
      tos_accepted: acceptedTermsSchema,
      user_tos_accepted: acceptedTermsSchema,
    }),
  ),
  paging: pagingSchema,
});

const audiencesSchema = z.object({
  data: z.array(z.object({ id: z.string(), description: z.string().optional() })),
  paging: pagingSchema,
});

const createdSchema = z.object({ id: z.string().min(1) });

const sentSchema = z.object({ num_invalid_entries: z.number().optional() });

const statusSchema = z.object({ code: z.number() }).optional();

const audienceSchema = z.object({
  approximate_count_lower_bound: z.number().optional(),
  approximate_count_upper_bound: z.number().optional(),
  delivery_status: statusSchema,
  operation_status: statusSchema,
});

function readUnusable(
  account: z.output<typeof accountsSchema>['data'][number],
): AdAccount['unusable'] {
  if (account.account_status !== openStatus) return 'closed';
  const hasAccepted = [account.tos_accepted, account.user_tos_accepted].some(
    (terms) => terms?.['custom_audience_tos'] === 1,
  );
  return hasAccepted ? undefined : 'terms_not_accepted';
}

function describe(reference: string) {
  return `Swiftwing ${reference}`;
}

function toRow(person: MatchDetails) {
  return [person.memberId, person.emailHash ?? '', person.phoneHash ?? ''];
}

function readMiddle({
  approximate_count_lower_bound: lower = -1,
  approximate_count_upper_bound: upper = -1,
}: z.output<typeof audienceSchema>) {
  return lower < 0 || upper < 0 ? undefined : Math.round((lower + upper) / 2);
}

export function createMetaRequests({
  settings,
  dependencies,
  send,
}: {
  settings: MetaSettings;
  dependencies: PlatformDependencies;
  send: Send;
}): AudienceRequests {
  function call<Schema extends z.ZodType>({
    path,
    query,
    accessToken,
    ...request
  }: Omit<PlatformRequest<Schema>, 'url'> & {
    path: string;
    query?: Record<string, string | undefined>;
    accessToken: string;
  }) {
    const proof = createAppSecretProof({ accessToken, appSecret: settings.clientSecret });
    return send({
      ...request,
      accessToken,
      url: buildUrl(settings.apiUrl, `/${metaApiVersion}${path}`, {
        ...query,
        appsecret_proof: proof,
      }),
    });
  }

  const accountFields = [
    'id,account_id,name,currency,account_status,tos_accepted',
    ...(settings.loginConfigId === undefined ? ['user_tos_accepted'] : []),
  ].join(',');

  async function* readPages<Item>(
    readPage: (after: string | undefined) => Promise<{
      data: { data: Item[]; paging?: z.output<typeof pagingSchema> };
    }>,
  ) {
    let after: string | undefined;
    do {
      const { data } = await readPage(after);
      yield data.data;
      after = data.paging?.next === undefined ? undefined : data.paging.cursors?.after;
    } while (after !== undefined);
  }

  return {
    listAccounts: async ({ accessToken }) => {
      const pages = readPages((after) =>
        call({
          operation: 'listAccounts',
          path: '/me/adaccounts',
          query: {
            fields: accountFields,
            limit: '200',
            after,
          },
          accessToken,
          schema: accountsSchema,
        }),
      );
      const accounts: AdAccount[] = [];
      for await (const page of pages) {
        for (const account of page) {
          accounts.push({
            id: account.account_id,
            name: account.name ?? account.account_id,
            currency: account.currency,
            loginAccountId: undefined,
            unusable: readUnusable(account),
          });
        }
      }
      return accounts;
    },

    findAudience: async ({ accessToken, accountId, reference }) => {
      const pages = readPages((after) =>
        call({
          operation: 'findAudience',
          path: `/act_${encodeURIComponent(accountId)}/customaudiences`,
          query: { fields: 'id,description', limit: '200', after },
          accessToken,
          schema: audiencesSchema,
        }),
      );
      for await (const page of pages) {
        const found = page.find(({ description }) => description === describe(reference));
        if (found) return found.id;
      }
      return undefined;
    },

    createAudience: async ({ accessToken, accountId, reference, name }) => {
      const { data } = await call({
        operation: 'createAudience',
        method: 'POST',
        path: `/act_${encodeURIComponent(accountId)}/customaudiences`,
        accessToken,
        form: {
          name,
          subtype: 'CUSTOM',
          description: describe(reference),
          customer_file_source: 'BOTH_USER_AND_PARTNER_PROVIDED',
        },
        schema: createdSchema,
      });
      return data.id;
    },

    renameAudience: async ({ accessToken, audienceId, name }) => {
      await call({
        operation: 'renameAudience',
        method: 'POST',
        path: `/${encodeURIComponent(audienceId)}`,
        accessToken,
        form: { name },
        schema: z.unknown(),
      });
    },

    deleteAudience: async ({ accessToken, audienceId }) => {
      await call({
        operation: 'deleteAudience',
        method: 'DELETE',
        path: `/${encodeURIComponent(audienceId)}`,
        accessToken,
        schema: z.unknown(),
      });
    },

    sendPeople: async (action, { accessToken, audienceId, people }) => {
      const operation = `${action}People`;
      const { data } = await call({
        operation,
        method: action === 'add' ? 'POST' : 'DELETE',
        path: `/${encodeURIComponent(audienceId)}/users`,
        accessToken,
        form: {
          payload: JSON.stringify({
            schema: ['EXTERN_ID', 'EMAIL', 'PHONE'],
            data: people.map(toRow),
          }),
        },
        schema: sentSchema,
      });
      if (data.num_invalid_entries) {
        dependencies.report?.({
          platform: 'meta',
          operation,
          event: 'entries_refused',
          count: data.num_invalid_entries,
          platformCode: undefined,
        });
      }
      return { refusedMemberIds: [], requestId: undefined };
    },

    readResult: async ({ accessToken, audienceId }) => {
      const operation = 'readResult';
      const { data } = await call({
        operation,
        path: `/${encodeURIComponent(audienceId)}`,
        query: {
          fields:
            'approximate_count_lower_bound,approximate_count_upper_bound,delivery_status,operation_status',
        },
        accessToken,
        schema: audienceSchema,
      });
      if (data.operation_status?.code === flagged) {
        throw new PlatformError({
          kind: 'blocked',
          platform: 'meta',
          operation,
          platformCode: flagged.toString(),
        });
      }
      const matchedCount = readMiddle(data);
      const statuses = new Map([
        [200, 'ready' as const],
        [300, 'too_small' as const],
      ]);
      const status = statuses.get(data.delivery_status?.code ?? 0);
      if (!status || matchedCount === undefined || data.operation_status?.code === stillMatching) {
        return { status: 'waiting' };
      }
      return { status, matchedCount, isExact: false };
    },
  };
}
