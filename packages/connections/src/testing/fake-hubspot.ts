import { z } from 'zod';
import { readForm, readJsonBody } from './fake-http.ts';
import type { FakeAnswer, FakeRequest, FakeRoute } from './fake-http.ts';
import type { FakeHubspotRecords } from './fake-hubspot-records.ts';
import type { FakeGrant, FakeSignIns } from './fake-sign-ins.ts';

export type FakeContactProperty = {
  name: string;
  label: string;
  isReadOnly?: boolean;
  isHidden?: boolean;
};

export type FakeContactRules = {
  properties: readonly FakeContactProperty[];
  requiredProperties: readonly string[];
  refusedValues: Readonly<Record<string, readonly string[]>>;
};

export type FakeContact = Readonly<Record<string, string>>;

const batchSchema = z.object({
  inputs: z
    .array(
      z.object({
        id: z.string().min(1),
        idProperty: z.literal('email'),
        objectWriteTraceId: z.string().optional(),
        properties: z.record(z.string(), z.string()),
      }),
    )
    .min(1)
    .max(100),
});

type ContactInput = z.output<typeof batchSchema>['inputs'][number];
type ContactProblem = { code: string; property: string };

function fail(status: number, category: string): FakeAnswer {
  return { status, body: { status: 'error', category, message: 'Fake HubSpot' } };
}

function toError({ code, property }: ContactProblem, traceId?: string) {
  return {
    status: 'error',
    category: 'VALIDATION_ERROR',
    message: 'Property values were not valid',
    context: traceId === undefined ? {} : { objectWriteTraceId: [traceId] },
    errors: [{ message: 'Fake HubSpot', code, context: { propertyName: [property] } }],
  };
}

export function createFakeHubspot({
  signIns,
  rules,
  contacts,
  records,
}: {
  signIns: FakeSignIns;
  rules: FakeContactRules;
  contacts: Map<string, FakeContact>;
  records: FakeHubspotRecords;
}): readonly FakeRoute[] {
  function answerIfSignedIn(scope: string, answer: FakeRoute['answer']): FakeRoute['answer'] {
    return (request, ...parts) => {
      const token = signIns.readAccessToken(request.accessToken);
      if (token.status !== 'valid') return fail(401, 'INVALID_AUTHENTICATION');
      return token.grant.scopes.includes(scope)
        ? answer(request, ...parts)
        : fail(403, 'MISSING_SCOPES');
    };
  }

  function giveTokens(request: FakeRequest): FakeAnswer {
    const form = readForm(request);
    if (!signIns.hasAppKeys(form)) return { status: 401, body: { error: 'invalid_client' } };
    const isRefresh = form.get('grant_type') === 'refresh_token';
    const grant = isRefresh ? undefined : signIns.exchangeCode(form);
    const tokens = isRefresh
      ? signIns.refresh(form.get('refresh_token'))
      : grant && signIns.issue(grant);
    if (!tokens) {
      return { status: 400, body: { error: 'invalid_grant', status: 'BAD_REFRESH_TOKEN' } };
    }
    return {
      status: 200,
      body: {
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        expires_in: tokens.accessTokenSeconds,
        hub_id: Number(tokens.grant.place.id),
        scopes: tokens.grant.scopes,
        token_type: 'bearer',
      },
    };
  }

  function answerForToken(
    answer: (grant: FakeGrant | undefined) => FakeAnswer,
  ): FakeRoute['answer'] {
    return (request) => {
      const form = readForm(request);
      if (!signIns.hasAppKeys(form)) return { status: 401, body: { error: 'invalid_client' } };
      const token = form.get('token');
      const isAccessToken = form.get('token_type_hint') === 'access_token';
      const grant = isAccessToken ? signIns.readAccessToken(token).grant : signIns.findGrant(token);
      return answer(grant);
    };
  }

  function findProblem({ id, properties }: ContactInput): ContactProblem | undefined {
    const known = { ...contacts.get(id.toLowerCase()), ...properties };
    const missing = rules.requiredProperties.find((property) => !known[property]);
    if (missing) return { code: 'REQUIRED_FIELD', property: missing };
    const names = new Set(rules.properties.map(({ name }) => name));
    const unknown = Object.keys(properties).find((property) => !names.has(property));
    if (unknown) return { code: 'PROPERTY_DOESNT_EXIST', property: unknown };
    const refused = Object.entries(properties).find(([property, value]) =>
      rules.refusedValues[property]?.includes(value),
    );
    return refused && { code: 'INVALID_OPTION', property: refused[0] };
  }

  function saveContact({ id, properties, objectWriteTraceId }: ContactInput) {
    const email = id.toLowerCase();
    const earlier = contacts.get(email);
    contacts.set(email, { ...earlier, ...properties, email });
    return { id: email, new: !earlier, objectWriteTraceId, properties: { ...properties, email } };
  }

  function upsertContacts(request: FakeRequest): FakeAnswer {
    const batch = readJsonBody(request, batchSchema);
    if (!batch) return fail(400, 'VALIDATION_ERROR');
    const checked = batch.inputs.map((input) => ({ input, problem: findProblem(input) }));
    const isTraced = batch.inputs.every(({ objectWriteTraceId }) => objectWriteTraceId);
    const problems = checked.flatMap(({ input, problem }) =>
      problem ? [toError(problem, input.objectWriteTraceId)] : [],
    );
    const [firstProblem] = problems;
    if (firstProblem && !isTraced) return { status: 400, body: firstProblem };
    const results = checked.flatMap(({ input, problem }) => (problem ? [] : [saveContact(input)]));
    return problems.length > 0
      ? {
          status: 207,
          body: { status: 'COMPLETE', results, numErrors: problems.length, errors: problems },
        }
      : { status: 200, body: { status: 'COMPLETE', results } };
  }

  return [
    { method: 'GET', path: /^\/oauth\/authorize$/, answer: signIns.openSignInPage },
    { method: 'POST', path: /^\/oauth\/2026-09\/token$/, answer: giveTokens },
    {
      method: 'POST',
      path: /^\/oauth\/2026-09\/token\/introspect$/,
      answer: answerForToken((grant) => ({
        status: 200,
        body: grant
          ? {
              active: true,
              hub_id: Number(grant.place.id),
              hub_domain: grant.place.name,
              user_id: Number(grant.person.id),
              user: grant.person.email,
              scopes: grant.scopes,
            }
          : { active: false },
      })),
    },
    {
      method: 'POST',
      path: /^\/oauth\/2026-09\/token\/revoke$/,
      answer: answerForToken((grant) => {
        signIns.revoke(({ id }) => id === grant?.id);
        return { status: 200, body: {} };
      }),
    },
    {
      method: 'GET',
      path: /^\/crm\/properties\/2026-09\/contacts$/,
      answer: answerIfSignedIn('crm.schemas.contacts.read', () => ({
        status: 200,
        body: {
          results: rules.properties.map(({ name, label, isReadOnly, isHidden }) => ({
            name,
            label,
            hidden: isHidden ?? false,
            modificationMetadata: { readOnlyValue: isReadOnly ?? false },
          })),
        },
      })),
    },
    {
      method: 'POST',
      path: /^\/crm\/objects\/2026-09\/contacts\/batch\/upsert$/,
      answer: answerIfSignedIn('crm.objects.contacts.write', upsertContacts),
    },
    ...records.routes.map(({ answer, scope, ...route }) => ({
      ...route,
      answer: answerIfSignedIn(scope, answer),
    })),
  ];
}
