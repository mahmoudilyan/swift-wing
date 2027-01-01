import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { FakeAdContext } from './fake-ad-context.ts';
import { readPage } from './fake-ad-context.ts';
import type { FakeAccount } from './fake-audiences.ts';
import { readForm, readJsonBody } from './fake-http.ts';
import type { FakeAnswer, FakeRequest, FakeRoute } from './fake-http.ts';

const customersPerPage = 25;
const listPath = /^\/v1\/accountTypes\/GOOGLE_ADS\/accounts\/(\d+)\/userLists\/(\d+)$/;
const listsPath = /^\/v1\/accountTypes\/GOOGLE_ADS\/accounts\/(\d+)\/userLists$/;
const dataScope = 'https://www.googleapis.com/auth/datamanager';
const adsScope = 'https://www.googleapis.com/auth/adwords';

const listSchema = z.object({
  displayName: z.string().min(1),
  integrationCode: z.string().min(1),
  membershipDuration: z.literal('46656000s'),
  ingestedUserListInfo: z.object({
    uploadKeyTypes: z.tuple([z.literal('CONTACT_ID')]),
    contactIdInfo: z.object({ dataSourceType: z.literal('DATA_SOURCE_TYPE_FIRST_PARTY') }),
  }),
});

const renameSchema = z.object({ displayName: z.string().min(1) });

const accountSchema = z.object({ accountType: z.literal('GOOGLE_ADS'), accountId: z.string() });
const hash = z.string().regex(/^[0-9a-f]{64}$/);

const membersSchema = z.strictObject({
  destinations: z.tuple([
    z.object({
      operatingAccount: accountSchema,
      loginAccount: accountSchema.optional(),
      productDestinationId: z.string(),
    }),
  ]),
  audienceMembers: z
    .array(
      z.object({
        userData: z.object({
          userIdentifiers: z
            .array(
              z.union([
                z.strictObject({ emailAddress: hash }),
                z.strictObject({ phoneNumber: hash }),
              ]),
            )
            .min(1)
            .max(10),
        }),
        consent: z
          .object({
            adUserData: z.literal('CONSENT_GRANTED'),
            adPersonalization: z.literal('CONSENT_GRANTED'),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(10_000),
  encoding: z.literal('HEX'),
});

const ingestSchema = membersSchema.extend({
  termsOfService: z.object({ customerMatchTermsOfServiceStatus: z.literal('ACCEPTED') }),
});

const searchSchema = z.object({ query: z.string(), pageToken: z.string().optional() });

type MemberChange = z.output<typeof membersSchema>;

function fail(status: number, name: string, reason?: string): FakeAnswer {
  return {
    status,
    body: {
      error: {
        code: status,
        message: 'Fake Google',
        status: name,
        details: [
          { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: name, metadata: {} },
          ...(reason === undefined
            ? []
            : [
                {
                  '@type': 'type.googleapis.com/google.rpc.BadRequest',
                  fieldViolations: [{ field: 'fake', description: 'Fake', reason }],
                },
              ]),
        ],
      },
    },
  };
}

function toCustomer(account: FakeAccount) {
  return {
    customerClient: {
      id: account.id,
      descriptiveName: account.name,
      currencyCode: account.currency,
      manager: account.state === 'manager',
      testAccount: account.state === 'test',
      status: account.state === 'closed' ? 'CANCELED' : 'ENABLED',
    },
  };
}

export function createFakeGoogleAds({
  signIns,
  audiences,
  accounts,
}: FakeAdContext): readonly FakeRoute[] {
  const audienceByRequest = new Map<string, string>();

  function answerIfSignedIn(scope: string, answer: FakeRoute['answer']): FakeRoute['answer'] {
    return (request, ...parts) => {
      const token = signIns.readAccessToken(request.accessToken);
      if (token.status !== 'valid') return fail(401, 'UNAUTHENTICATED');
      return token.grant.scopes.includes(scope)
        ? answer(request, ...parts)
        : fail(403, 'PERMISSION_DENIED');
    };
  }

  function findProblem(accountId: string, managerId: string | undefined) {
    const account = accounts.list.find(({ id }) => id === accountId);
    if (!account || account.managerId !== managerId) return fail(403, 'PERMISSION_DENIED');
    if (account.state === 'closed') return fail(403, 'PERMISSION_DENIED', 'CUSTOMER_NOT_ENABLED');
    if (account.state === 'terms_not_accepted') {
      return fail(400, 'INVALID_ARGUMENT', 'TERMS_AND_CONDITIONS_NOT_SIGNED');
    }
    return undefined;
  }

  function answerForAccount(
    answer: (accountId: string, request: FakeRequest, listId: string) => FakeAnswer,
  ): FakeRoute['answer'] {
    return answerIfSignedIn(dataScope, (request, accountId = '', listId = '') => {
      const managerId = request.headers['login-account']?.split('/').at(-1);
      const problem = findProblem(accountId, managerId);
      if (problem) return problem;
      const isKnown = listId === '' || audiences.find(listId)?.accountId === accountId;
      return isKnown ? answer(accountId, request, listId) : fail(404, 'NOT_FOUND');
    });
  }

  function isNameTaken(accountId: string, name: string, ownId = '') {
    return audiences.listStored(accountId).some((list) => list.name === name && list.id !== ownId);
  }

  function giveTokens(form: URLSearchParams): FakeAnswer {
    if (!signIns.hasAppKeys(form)) return { status: 401, body: { error: 'invalid_client' } };
    const isRefresh = form.get('grant_type') === 'refresh_token';
    const grant = isRefresh ? undefined : signIns.exchangeCode(form);
    const tokens = isRefresh
      ? signIns.refresh(form.get('refresh_token'))
      : grant && signIns.issue(grant);
    if (!tokens) return { status: 400, body: { error: 'invalid_grant' } };
    return {
      status: 200,
      body: {
        access_token: tokens.accessToken,
        expires_in: tokens.accessTokenSeconds,
        refresh_token: isRefresh ? undefined : tokens.refreshToken,
        refresh_token_expires_in: tokens.refreshTokenSeconds,
        scope: tokens.grant.scopes.join(' '),
        token_type: 'Bearer',
      },
    };
  }

  function changeMembers(
    schema: z.ZodType<MemberChange>,
    change: (id: string, identifiers: readonly string[]) => void,
  ) {
    return answerIfSignedIn(dataScope, (request) => {
      const body = readJsonBody(request, schema);
      if (!body) return fail(400, 'INVALID_ARGUMENT', 'REQUIRED_FIELD_MISSING');
      const [destination] = body.destinations;
      const accountId = destination.operatingAccount.accountId;
      const problem = findProblem(accountId, destination.loginAccount?.accountId);
      if (problem) return problem;
      const audienceId = destination.productDestinationId;
      if (audiences.find(audienceId)?.accountId !== accountId) {
        return fail(400, 'INVALID_ARGUMENT', 'INVALID_USER_LIST_ID');
      }
      for (const { userData } of body.audienceMembers) {
        change(
          audienceId,
          userData.userIdentifiers.flatMap((identifier) => Object.values(identifier)),
        );
      }
      const requestId = randomUUID();
      audienceByRequest.set(requestId, audienceId);
      return { status: 200, body: { requestId } };
    });
  }

  function readRequestStatus({ query }: FakeRequest): FakeAnswer {
    const audienceId = audienceByRequest.get(query.get('requestId') ?? '');
    if (audienceId === undefined || !audiences.find(audienceId)) {
      return fail(400, 'INVALID_ARGUMENT', 'INVALID_REQUEST_ID');
    }
    const { status } = audiences.readResult(audienceId);
    const requestStatus =
      status === 'waiting' ? 'PROCESSING' : status === 'failed' ? 'FAILED' : 'SUCCESS';
    return { status: 200, body: { requestStatusPerDestination: [{ requestStatus }] } };
  }

  function readMatchRate(listId: string) {
    const size = audiences.find(listId)?.people.size ?? 0;
    const result = audiences.readResult(listId);
    if (result.status !== 'ready' || size === 0) return undefined;
    return Math.min(100, Math.round((result.matchedCount / size) * 100));
  }

  function searchCustomers(rootId: string, request: FakeRequest): FakeAnswer {
    const search = readJsonBody(request, searchSchema);
    const root = accounts.list.find(({ id }) => id === rootId);
    if (!search?.query.includes('FROM customer_client')) return fail(400, 'INVALID_ARGUMENT');
    if (!root || request.headers['login-customer-id'] !== rootId) {
      return fail(403, 'PERMISSION_DENIED');
    }
    if (root.state === 'closed') return fail(403, 'PERMISSION_DENIED', 'CUSTOMER_NOT_ENABLED');
    const customers = [root, ...accounts.list.filter(({ managerId }) => managerId === rootId)];
    const { page, next } = readPage(customers, Number(search.pageToken ?? 0), customersPerPage);
    return { status: 200, body: { results: page.map(toCustomer), nextPageToken: next } };
  }

  return [
    { method: 'GET', path: /^\/o\/oauth2\/v2\/auth$/, answer: signIns.openSignInPage },
    { method: 'POST', path: /^\/token$/, answer: (request) => giveTokens(readForm(request)) },
    {
      method: 'POST',
      path: /^\/revoke$/,
      answer: (request) => {
        const grant = signIns.findGrant(readForm(request).get('token'));
        if (!grant || grant.isRevoked) return { status: 400, body: { error: 'invalid_token' } };
        signIns.revoke(({ person }) => person.id === grant.person.id);
        return { status: 200, body: {} };
      },
    },
    {
      method: 'GET',
      path: /^\/v1\/userinfo$/,
      answer: answerIfSignedIn('openid', ({ accessToken }) => {
        const person = signIns.readAccessToken(accessToken).grant?.person;
        return { status: 200, body: { sub: person?.id, name: person?.name, email: person?.email } };
      }),
    },
    {
      method: 'GET',
      path: /^\/v26\/customers:listAccessibleCustomers$/,
      answer: answerIfSignedIn(adsScope, () => ({
        status: 200,
        body: {
          resourceNames: accounts.list
            .filter(({ managerId }) => managerId === undefined)
            .map(({ id }) => `customers/${id}`),
        },
      })),
    },
    {
      method: 'POST',
      path: /^\/v26\/customers\/(\d+)\/googleAds:search$/,
      answer: answerIfSignedIn(adsScope, (request, rootId = '') =>
        searchCustomers(rootId, request),
      ),
    },
    {
      method: 'GET',
      path: listsPath,
      answer: answerForAccount((accountId, { query }) => {
        const reference = /^integration_code = "([^"]+)"$/.exec(query.get('filter') ?? '')?.[1];
        if (!reference) return fail(400, 'INVALID_ARGUMENT', 'INVALID_FILTER');
        const found = audiences
          .listStored(accountId)
          .filter((list) => list.reference === reference)
          .map(({ id, name }) => ({ id, displayName: name, integrationCode: reference }));
        return { status: 200, body: found.length > 0 ? { userLists: found } : {} };
      }),
    },
    {
      method: 'POST',
      path: listsPath,
      answer: answerForAccount((accountId, request) => {
        const list = readJsonBody(request, listSchema);
        if (!list) return fail(400, 'INVALID_ARGUMENT', 'REQUIRED_FIELD_MISSING');
        if (isNameTaken(accountId, list.displayName)) {
          return fail(400, 'INVALID_ARGUMENT', 'DISPLAY_NAME_ALREADY_USED');
        }
        const reference = list.integrationCode;
        const id = audiences.create({ accountId, name: list.displayName, reference });
        return { status: 200, body: { id, integrationCode: reference } };
      }),
    },
    {
      method: 'GET',
      path: listPath,
      answer: answerForAccount((_accountId, _request, listId) => ({
        status: 200,
        body: {
          id: listId,
          ingestedUserListInfo: {
            contactIdInfo: { matchRatePercentage: readMatchRate(listId) },
          },
        },
      })),
    },
    {
      method: 'PATCH',
      path: listPath,
      answer: answerForAccount((accountId, request, listId) => {
        const change = readJsonBody(request, renameSchema);
        if (!change || request.query.get('updateMask') !== 'displayName') {
          return fail(400, 'INVALID_ARGUMENT', 'INVALID_UPDATE_MASK');
        }
        if (isNameTaken(accountId, change.displayName, listId)) {
          return fail(400, 'INVALID_ARGUMENT', 'DISPLAY_NAME_ALREADY_USED');
        }
        audiences.rename(listId, change.displayName);
        return { status: 200, body: { id: listId } };
      }),
    },
    {
      method: 'DELETE',
      path: listPath,
      answer: answerForAccount((_accountId, _request, listId) => {
        audiences.delete(listId);
        return { status: 200, body: {} };
      }),
    },
    {
      method: 'POST',
      path: /^\/v1\/audienceMembers:ingest$/,
      answer: changeMembers(ingestSchema, audiences.addPerson),
    },
    {
      method: 'POST',
      path: /^\/v1\/audienceMembers:remove$/,
      answer: changeMembers(membersSchema, audiences.removePerson),
    },
    {
      method: 'GET',
      path: /^\/v1\/requestStatus:retrieve$/,
      answer: answerIfSignedIn(dataScope, readRequestStatus),
    },
  ];
}
