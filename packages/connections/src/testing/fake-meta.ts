import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { FakeAdContext } from './fake-ad-context.ts';
import { readPage } from './fake-ad-context.ts';
import type { FakeAccount, FakeResult } from './fake-audiences.ts';
import { readForm } from './fake-http.ts';
import type { FakeAnswer, FakeRequest, FakeRoute } from './fake-http.ts';

const accountsPerPage = 25;
const descriptionPrefix = 'Swiftwing ';
const shortTokenSeconds = 2 * 60 * 60;
const smallestAudience = 100;
const hash = z.string().regex(/^(?:|[0-9a-f]{64})$/);

const payloadSchema = z.strictObject({
  schema: z.tuple([z.literal('EXTERN_ID'), z.literal('EMAIL'), z.literal('PHONE')]),
  data: z
    .array(z.tuple([z.string().min(1), z.string(), z.string()]))
    .min(1)
    .max(10_000),
});

const statusCodes: Record<FakeResult['status'], { delivery: number; operation: number }> = {
  waiting: { delivery: 300, operation: 441 },
  expired: { delivery: 300, operation: 100 },
  archived: { delivery: 300, operation: 100 },
  failed: { delivery: 400, operation: 500 },
  flagged: { delivery: 400, operation: 471 },
  ready: { delivery: 200, operation: 200 },
};

const accountStatuses: Partial<Record<FakeAccount['state'], number>> = { closed: 101 };

function fail(code: number, subcode?: number, status = 400): FakeAnswer {
  return {
    status,
    body: {
      error: { message: 'Fake Meta', type: 'OAuthException', code, error_subcode: subcode },
    },
  };
}

function readPayload(form: URLSearchParams) {
  try {
    return payloadSchema.safeParse(JSON.parse(form.get('payload') ?? '')).data;
  } catch {
    return undefined;
  }
}

function describeResult(result: FakeResult) {
  const { delivery, operation } = statusCodes[result.status];
  const matched = result.status === 'ready' ? result.matchedCount : undefined;
  const isSmall = matched !== undefined && matched < smallestAudience;
  const spread = Math.floor((matched ?? 0) * 0.05);
  return {
    approximate_count_lower_bound: matched === undefined ? -1 : matched - spread,
    approximate_count_upper_bound: matched === undefined ? -1 : matched + spread,
    delivery_status: { code: isSmall ? 300 : delivery, description: 'Fake' },
    operation_status: { code: operation, description: 'Fake' },
  };
}

export function createFakeMeta({
  signIns,
  audiences,
  accounts,
  now,
}: FakeAdContext): readonly FakeRoute[] {
  const appToken = `${signIns.keys.clientId}|${signIns.keys.clientSecret}`;

  function hasProof({ query, accessToken = '' }: FakeRequest) {
    const proof = createHmac('sha256', signIns.keys.clientSecret).update(accessToken).digest('hex');
    return query.get('appsecret_proof') === proof;
  }

  function answerIfSignedIn(answer: FakeRoute['answer']): FakeRoute['answer'] {
    return (request, ...parts) => {
      if (signIns.readAccessToken(request.accessToken).status !== 'valid') return fail(190, 463);
      return hasProof(request) ? answer(request, ...parts) : fail(100);
    };
  }

  function answerForAccount(
    answer: (accountId: string, request: FakeRequest) => FakeAnswer,
  ): FakeRoute['answer'] {
    return answerIfSignedIn((request, accountId = '') => {
      const account = accounts.list.find(({ id }) => id === accountId);
      if (!account || account.state === 'view_only') return fail(200);
      if (account.state === 'terms_not_accepted') return fail(200, 1_870_090);
      return answer(accountId, request);
    });
  }

  function answerForAudience(
    answer: (id: string, request: FakeRequest) => FakeAnswer,
  ): FakeRoute['answer'] {
    return answerIfSignedIn((request, id = '') =>
      audiences.find(id) ? answer(id, request) : fail(100, 33),
    );
  }

  function giveToken({ query }: FakeRequest): FakeAnswer {
    if (!signIns.hasAppKeys(query)) return fail(1);
    if (query.get('grant_type') === 'fb_exchange_token') {
      const token = signIns.readAccessToken(query.get('fb_exchange_token'));
      if (token.status !== 'valid') return fail(190);
      const long = signIns.issue(token.grant);
      return {
        status: 200,
        body: { access_token: long.accessToken, expires_in: long.accessTokenSeconds },
      };
    }
    const grant = signIns.exchangeCode(query);
    if (!grant) return fail(100, 36_007);
    const { accessToken } = grant.usesConfiguration
      ? signIns.issueWithoutEnd(grant)
      : signIns.issue(grant, shortTokenSeconds);
    return {
      status: 200,
      body: {
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: grant.usesConfiguration ? undefined : shortTokenSeconds,
      },
    };
  }

  function inspectToken(request: FakeRequest): FakeAnswer {
    if (request.accessToken !== appToken || !hasProof(request)) return fail(190);
    const token = signIns.readAccessToken(request.query.get('input_token'));
    if (token.status !== 'valid') return { status: 200, body: { data: { is_valid: false } } };
    return {
      status: 200,
      body: {
        data: {
          type: token.grant.usesConfiguration ? 'SYSTEM_USER' : 'USER',
          is_valid: true,
          issued_at: Math.floor(now().getTime() / 1000),
          expires_at: token.endsAt === undefined ? 0 : Math.floor(token.endsAt / 1000),
          scopes: token.grant.scopes,
          user_id: token.grant.person.id,
        },
      },
    };
  }

  function changePeople(change: (id: string, identifiers: readonly string[]) => void) {
    return answerForAudience((id, request) => {
      const payload = readPayload(readForm(request));
      if (!payload) return fail(100);
      let invalidCount = 0;
      for (const [externalId, email, phone] of payload.data) {
        const isValid = hash.safeParse(email).success && hash.safeParse(phone).success;
        if (isValid) change(id, [externalId, email, phone].filter(Boolean));
        else invalidCount += 1;
      }
      return {
        status: 200,
        body: {
          audience_id: id,
          num_received: payload.data.length,
          num_invalid_entries: invalidCount,
        },
      };
    });
  }

  function answerPage<Item>(request: FakeRequest, items: readonly Item[], count: number) {
    const { page, next } = readPage(items, Number(request.query.get('after') ?? 0), count);
    const paging = next && { cursors: { after: next }, next: 'https://graph.facebook.com/next' };
    return { status: 200, body: { data: page, paging } };
  }

  return [
    { method: 'GET', path: /^\/v27\.0\/dialog\/oauth$/, answer: signIns.openSignInPage },
    { method: 'GET', path: /^\/v27\.0\/oauth\/access_token$/, answer: giveToken },
    { method: 'GET', path: /^\/v27\.0\/debug_token$/, answer: inspectToken },
    {
      method: 'GET',
      path: /^\/v27\.0\/me$/,
      answer: answerIfSignedIn(({ accessToken }) => {
        const person = signIns.readAccessToken(accessToken).grant?.person;
        return { status: 200, body: { id: person?.id, name: person?.name } };
      }),
    },
    {
      method: 'GET',
      path: /^\/v27\.0\/me\/adaccounts$/,
      answer: answerIfSignedIn((request) =>
        answerPage(
          request,
          accounts.list.map(({ id, name, currency, state }) => ({
            id: `act_${id}`,
            account_id: id,
            name,
            currency,
            account_status: accountStatuses[state] ?? 1,
            tos_accepted: state === 'terms_not_accepted' ? undefined : { custom_audience_tos: 1 },
          })),
          accountsPerPage,
        ),
      ),
    },
    {
      method: 'DELETE',
      path: /^\/v27\.0\/([^/]+)\/permissions$/,
      answer: answerIfSignedIn((_request, personId) => {
        signIns.revoke(({ person }) => person.id === personId);
        return { status: 200, body: { success: true } };
      }),
    },
    {
      method: 'GET',
      path: /^\/v27\.0\/act_([^/]+)\/customaudiences$/,
      answer: answerForAccount((accountId, request) =>
        answerPage(
          request,
          audiences
            .listStored(accountId)
            .map(({ id, reference }) => ({ id, description: `${descriptionPrefix}${reference}` })),
          Number(request.query.get('limit') ?? 25),
        ),
      ),
    },
    {
      method: 'POST',
      path: /^\/v27\.0\/act_([^/]+)\/customaudiences$/,
      answer: answerForAccount((accountId, request) => {
        const form = readForm(request);
        const name = form.get('name');
        const isComplete =
          form.get('subtype') === 'CUSTOM' &&
          form.get('customer_file_source') === 'BOTH_USER_AND_PARTNER_PROVIDED';
        if (!name || !isComplete) return fail(100);
        const reference = (form.get('description') ?? '').slice(descriptionPrefix.length);
        return { status: 200, body: { id: audiences.create({ accountId, name, reference }) } };
      }),
    },
    {
      method: 'GET',
      path: /^\/v27\.0\/(\d+)$/,
      answer: answerForAudience((id) => ({
        status: 200,
        body: { id, ...describeResult(audiences.readResult(id)) },
      })),
    },
    {
      method: 'POST',
      path: /^\/v27\.0\/(\d+)$/,
      answer: answerForAudience((id, request) => {
        const name = readForm(request).get('name');
        if (!name) return fail(100);
        audiences.rename(id, name);
        return { status: 200, body: { success: true } };
      }),
    },
    {
      method: 'DELETE',
      path: /^\/v27\.0\/(\d+)$/,
      answer: answerForAudience((id) => {
        if (audiences.find(id)?.isInUse) return fail(2656);
        audiences.delete(id);
        return { status: 200, body: { success: true } };
      }),
    },
    {
      method: 'POST',
      path: /^\/v27\.0\/(\d+)\/users$/,
      answer: changePeople(audiences.addPerson),
    },
    {
      method: 'DELETE',
      path: /^\/v27\.0\/(\d+)\/users$/,
      answer: changePeople(audiences.removePerson),
    },
  ];
}
