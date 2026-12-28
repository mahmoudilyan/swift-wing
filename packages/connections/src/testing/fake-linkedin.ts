import { z } from 'zod';
import type { FakeAdContext } from './fake-ad-context.ts';
import { readPage } from './fake-ad-context.ts';
import type { FakeResult } from './fake-audiences.ts';
import { readForm, readJsonBody } from './fake-http.ts';
import type { FakeAnswer, FakeRequest, FakeRoute } from './fake-http.ts';

const accountPrefix = 'urn:li:sponsoredAccount:';
const usersPerPage = 10;
const accountsPerPage = 25;
const largestBatch = 5000;

const segmentSchema = z.object({
  name: z.string().min(1),
  sourcePlatform: z.literal('PARTNER_API'),
  sourceSegmentId: z.string().min(1),
  account: z.string().startsWith(accountPrefix),
  type: z.literal('USER'),
  destinations: z.tuple([z.object({ destination: z.literal('LINKEDIN') })]),
});

const renameSchema = z.object({
  patch: z.object({ $set: z.object({ name: z.string().min(1) }) }),
});

const usersSchema = z.object({
  elements: z.array(z.record(z.string(), z.unknown())).min(1).max(largestBatch),
});

const userSchema = z
  .strictObject({
    action: z.enum(['ADD', 'REMOVE']),
    userIds: z
      .array(
        z.object({
          idType: z.literal('SHA256_EMAIL'),
          idValue: z.string().regex(/^[0-9a-f]{64}$/),
        }),
      )
      .min(1)
      .optional(),
    firstName: z.string().min(1).max(35).optional(),
    lastName: z.string().min(1).max(35).optional(),
    title: z.string().min(1).max(100).optional(),
    company: z.string().min(1).max(50).optional(),
    country: z.string().length(2).optional(),
  })
  .refine(({ userIds, firstName, lastName }) => userIds ?? (firstName && lastName));

const statusNames: Record<FakeResult['status'], string> = {
  waiting: 'BUILDING',
  expired: 'EXPIRED',
  archived: 'ARCHIVED',
  failed: 'FAILED',
  flagged: 'FAILED',
  ready: 'READY',
};

function fail(status: number, code: string): FakeAnswer {
  return { status, body: { status, code, message: `Fake LinkedIn: ${code}` } };
}

function readIdentifiers(user: z.output<typeof userSchema>) {
  const { userIds = [], firstName, lastName, company } = user;
  const name =
    firstName && lastName ? [[firstName, lastName, company].join('|').toLowerCase()] : [];
  return [...userIds.map(({ idValue }) => idValue), ...name];
}

export function createFakeLinkedin({
  signIns,
  audiences,
  accounts,
}: FakeAdContext): readonly FakeRoute[] {
  function answerIfSignedIn(answer: FakeRoute['answer'], scope?: string): FakeRoute['answer'] {
    return (request, ...parts) => {
      const token = signIns.readAccessToken(request.accessToken);
      if (token.status !== 'valid') return fail(401, 'INVALID_ACCESS_TOKEN');
      const isAllowed = scope === undefined || token.grant.scopes.includes(scope);
      return isAllowed ? answer(request, ...parts) : fail(403, 'ACCESS_DENIED');
    };
  }

  function answerRest(scope: string, answer: FakeRoute['answer']) {
    return answerIfSignedIn((request, ...parts) => {
      const { headers } = request;
      const hasVersions =
        /^\d{6}$/.test(headers['linkedin-version'] ?? '') &&
        headers['x-restli-protocol-version'] === '2.0.0';
      return hasVersions ? answer(request, ...parts) : fail(400, 'VERSION_MISSING');
    }, scope);
  }

  function answerForSegment(
    answer: (id: string, request: FakeRequest) => FakeAnswer,
  ): FakeRoute['answer'] {
    return answerRest('rw_dmp_segments', (request, id = '') => {
      const segment = audiences.find(id);
      if (!segment) return fail(404, 'NOT_FOUND');
      const account = accounts.list.find((candidate) => candidate.id === segment.accountId);
      return account?.state === 'open' ? answer(id, request) : fail(403, 'ACCESS_DENIED');
    });
  }

  function giveTokens(form: URLSearchParams): FakeAnswer {
    if (!signIns.hasAppKeys(form)) return { status: 401, body: { error: 'invalid_client' } };
    const isRefresh = form.get('grant_type') === 'refresh_token';
    const grant = isRefresh ? undefined : signIns.exchangeCode(form);
    const tokens = isRefresh
      ? signIns.refresh(form.get('refresh_token'))
      : grant && signIns.issue(grant);
    if (!tokens) {
      return {
        status: isRefresh ? 400 : 401,
        body: {
          error: 'invalid_request',
          error_description: isRefresh
            ? 'The provided authorization grant or refresh token is invalid, expired or revoked'
            : 'Unable to retrieve access token: authorization code not found',
        },
      };
    }
    return {
      status: 200,
      body: {
        access_token: tokens.accessToken,
        expires_in: tokens.accessTokenSeconds,
        refresh_token: tokens.refreshToken,
        refresh_token_expires_in: tokens.refreshTokenSeconds,
        scope: tokens.grant.scopes.join(','),
      },
    };
  }

  function createSegment(request: FakeRequest): FakeAnswer {
    const segment = readJsonBody(request, segmentSchema);
    if (!segment) return fail(400, 'BAD_REQUEST');
    const accountId = segment.account.slice(accountPrefix.length);
    const account = accounts.list.find(({ id }) => id === accountId);
    if (account?.state !== 'open') return fail(403, 'ACCESS_DENIED');
    const id = audiences.create({
      accountId,
      name: segment.name,
      reference: segment.sourceSegmentId,
    });
    return { status: 201, headers: { 'x-restli-id': id } };
  }

  function sendUsers(id: string, request: FakeRequest): FakeAnswer {
    const batch = readJsonBody(request, usersSchema);
    if (!batch || request.headers['x-restli-method'] !== 'BATCH_CREATE') {
      return fail(400, 'BAD_REQUEST');
    }
    const elements = batch.elements.map((element) => {
      const user = userSchema.safeParse(element).data;
      if (!user) return { status: 400, error: { status: 400, message: 'Validation failed' } };
      const change = user.action === 'ADD' ? audiences.addPerson : audiences.removePerson;
      change(id, readIdentifiers(user));
      return { status: 201 };
    });
    return { status: 200, body: { elements } };
  }

  return [
    { method: 'GET', path: /^\/oauth\/v2\/authorization$/, answer: signIns.openSignInPage },
    {
      method: 'POST',
      path: /^\/oauth\/v2\/accessToken$/,
      answer: (request) => giveTokens(readForm(request)),
    },
    {
      method: 'GET',
      path: /^\/v2\/userinfo$/,
      answer: answerIfSignedIn((request) => {
        const token = signIns.readAccessToken(request.accessToken);
        return {
          status: 200,
          body: { sub: token.grant?.person.id, name: token.grant?.person.name },
        };
      }, 'profile'),
    },
    {
      method: 'GET',
      path: /^\/rest\/adAccountUsers$/,
      answer: answerRest('r_ads', ({ query }) => {
        const start = Number(query.get('start') ?? 0);
        const { page } = readPage(accounts.list, start, usersPerPage);
        return {
          status: 200,
          body: {
            elements: page.map(({ id, state }) => ({
              account: `${accountPrefix}${id}`,
              role: state === 'view_only' ? 'VIEWER' : 'CAMPAIGN_MANAGER',
            })),
            paging: { start, count: usersPerPage, links: [], total: accounts.list.length },
          },
        };
      }),
    },
    {
      method: 'GET',
      path: /^\/rest\/adAccounts$/,
      answer: answerRest('r_ads', ({ query }) => {
        if (query.get('search') !== '(status:(values:List(ACTIVE)))')
          return fail(400, 'BAD_SEARCH');
        const active = accounts.list.filter(({ state }) => state !== 'closed');
        const { page, next } = readPage(
          active,
          Number(query.get('pageToken') ?? 0),
          accountsPerPage,
        );
        return {
          status: 200,
          body: {
            elements: page.map(({ id, name, currency, state }) => ({
              id: Number(id),
              name,
              currency,
              test: state === 'test',
              status: 'ACTIVE',
            })),
            metadata: { nextPageToken: next },
          },
        };
      }),
    },
    {
      method: 'GET',
      path: /^\/rest\/dmpSegments$/,
      answer: answerRest('rw_dmp_segments', ({ query }) => {
        const accountId = (query.get('account') ?? '').slice(accountPrefix.length);
        const reference = query.get('sourceSegmentId');
        return {
          status: 200,
          body: {
            elements: audiences
              .listStored(accountId)
              .filter((segment) => reference === null || segment.reference === reference)
              .map((segment) => ({
                id: Number(segment.id),
                name: segment.name,
                sourceSegmentId: segment.reference,
              })),
          },
        };
      }),
    },
    {
      method: 'POST',
      path: /^\/rest\/dmpSegments$/,
      answer: answerRest('rw_dmp_segments', createSegment),
    },
    {
      method: 'POST',
      path: /^\/rest\/dmpSegments\/([^/]+)$/,
      answer: answerForSegment((id, request) => {
        const change = readJsonBody(request, renameSchema);
        if (!change) return fail(400, 'BAD_REQUEST');
        audiences.rename(id, change.patch.$set.name);
        return { status: 204 };
      }),
    },
    {
      method: 'DELETE',
      path: /^\/rest\/dmpSegments\/([^/]+)$/,
      answer: answerForSegment((id) => {
        if (audiences.find(id)?.isInUse) return fail(400, 'BAD_REQUEST');
        audiences.delete(id);
        return { status: 204 };
      }),
    },
    {
      method: 'POST',
      path: /^\/rest\/dmpSegments\/([^/]+)\/users$/,
      answer: answerForSegment(sendUsers),
    },
    {
      method: 'GET',
      path: /^\/rest\/dmpSegments\/([^/]+)\/destinations\/LINKEDIN$/,
      answer: answerForSegment((id) => {
        const result = audiences.readResult(id);
        const audienceSize = result.status === 'ready' ? result.matchedCount : undefined;
        return {
          status: 200,
          body: { destination: 'LINKEDIN', status: statusNames[result.status], audienceSize },
        };
      }),
    },
  ];
}
