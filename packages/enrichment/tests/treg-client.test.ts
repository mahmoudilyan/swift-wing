import { afterEach, expect, test, vi } from 'vitest';
import { createTregClient, hashLookupInput, tokenFingerprint } from '../src/treg/index.ts';
import type { TregSettings } from '../src/treg/index.ts';
import { ada, crawlEmail, foundAda, now, openTestClient, sumCosts } from './open-test-client.ts';

const value = { value: 'ada@acme.example', verification: 'verified' };
const paid = { kind: 'found', value, charge: { micros: 990, source: 'treg' } };

afterEach(() => {
  vi.restoreAllMocks();
});

function shortenTimeouts() {
  const createTimeout = AbortSignal.timeout.bind(AbortSignal);
  return vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => createTimeout(30));
}

function openWithFetch(fetch: TregSettings['fetch']) {
  const client = createTregClient({
    url: 'https://treg.example',
    token: 'secret-token',
    now: () => now,
    fetch,
    log: () => undefined,
  });
  return client.lookUp({
    endpointId: crawlEmail,
    output: 'work_email',
    inputs: ada,
    workspaceId: 'workspace-1',
    lookupId: 'lookup-1',
    maximumMicros: 990,
  });
}

test('sends the headers of a paid lookup', async () => {
  const { lookUp, requests } = openTestClient();
  await lookUp();
  await lookUp({ endpointId: 'trykitt.people.email.find', lookupId: 'two', maximumMicros: 5000 });
  const [get, post] = requests;

  expect(get?.url).toBe(
    'https://treg.example/call/crawl4ai.people.email.find?name=Ada+Example&domain=acme.example',
  );
  expect(get?.redirect).toBe('error');
  expect(Object.fromEntries(get?.headers ?? [])).toEqual({
    accept: 'application/json',
    'idempotency-key': 'lookup-1',
    'x-treg-meta': 'workspace=workspace-1',
    'x-treg-route-max-cost': '0.000990',
    'x-treg-token': 'secret-token',
  });
  expect(post?.method).toBe('POST');
  expect(post?.headers.get('Content-Type')).toBe('application/json');
  await expect(post?.json()).resolves.toEqual({
    fullName: 'Ada Example',
    domain: 'acme.example',
    realtime: true,
  });
});

test('tags every call, and gives every call that can cost a key and a maximum', async () => {
  const { client, lookUp, requests } = openTestClient();
  const workspaceId = 'workspace-1';
  const filters = { countries: ['Germany'] };
  await lookUp();
  await client.findCompanyDomain({ workspaceId, company: 'Acme' });
  await client.verifyEmail({ workspaceId, lookupId: 'check', email: 'ada@acme.example' });
  await client.searchPeople({ workspaceId, filters, page: 1, purpose: 'preview' });
  await client.countPeople({ workspaceId, filters });

  expect(requests).toHaveLength(5);
  for (const { headers } of requests) {
    const maximum = headers.get('X-Treg-Route-Max-Cost');
    expect(headers.get('X-Treg-Meta')).toBe('workspace=workspace-1');
    expect(maximum).toMatch(/^0\.\d{6}$/);
    expect(headers.has('Idempotency-Key')).toBe(maximum !== '0.000000');
  }
});

test('waits as long as each kind of call may take', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  const { client, lookUp } = openTestClient();
  const workspaceId = 'workspace-1';
  await lookUp();
  await client.countPeople({ workspaceId, filters: { countries: ['Germany'] } });
  await client.verifyEmail({ workspaceId, lookupId: 'check', email: 'ada@acme.example' });

  expect(timeout.mock.calls).toEqual([[90_000], [60_000], [20_000]]);
});

test('sends nothing without usable inputs', async () => {
  const { lookUp, requests } = openTestClient();

  await expect(lookUp({ inputs: { name: 'Ada', company: 'Acme' } })).resolves.toEqual({
    kind: 'failed_final',
    reason: 'missing_input',
    charge: { micros: 0, source: 'treg' },
    trace: { tregCallId: null, servedVia: null },
  });
  expect(requests).toEqual([]);
});

test('answers a repeated lookup with the first answer and its original cost', async () => {
  const { lookUp, treg } = openTestClient();
  treg.script(crawlEmail, [foundAda]);

  const first = await lookUp();
  const second = await lookUp();

  expect(first).toMatchObject({ ...paid, trace: { servedVia: 'sample' } });
  expect(second).toEqual(first);
  expect(treg.calls.map(({ costMicros }) => costMicros)).toEqual([990, 0]);
});

test('never pays twice when the connection drops after the answer', async () => {
  const { lookUp, treg } = openTestClient();
  const inputs = { linkedin_url: 'https://www.linkedin.com/in/sample-0-ada-abbott' };
  const endpointId = 'trykitt.people.email.find';
  const request = {
    endpointId,
    inputs: { ...inputs, name: 'Ada Abbott', domain: 'amber-analytics.example' },
    maximumMicros: 5000,
  } as const;
  treg.script(endpointId, [{ kind: 'answer_then_drop' }]);

  await expect(lookUp(request)).resolves.toMatchObject({
    kind: 'unknown_charge',
    reason: 'connection_lost',
    mayRepeat: true,
  });
  const repeated = await lookUp(request);

  expect(repeated).toMatchObject({ charge: { micros: sumCosts(treg), source: 'treg' } });
  expect(treg.calls).toHaveLength(2);
});

test('repeats a lookup that timed out', async () => {
  shortenTimeouts();
  const { lookUp, treg } = openTestClient();
  treg.script(crawlEmail, [{ kind: 'hang' }, foundAda]);

  await expect(lookUp()).resolves.toMatchObject({
    kind: 'unknown_charge',
    reason: 'timed_out',
    mayRepeat: true,
  });
  await expect(lookUp()).resolves.toMatchObject(paid);
  expect(treg.calls.filter(({ costMicros }) => costMicros > 0)).toHaveLength(1);
});

test('times out while the body is still arriving', async () => {
  shortenTimeouts();
  const outcome = openWithFetch(({ signal }) => {
    const body = new ReadableStream({
      start(controller) {
        signal.addEventListener('abort', () => {
          controller.error(new Error('cancelled'));
        });
      },
    });
    return Promise.resolve(new Response(body));
  });

  await expect(outcome).resolves.toMatchObject({ kind: 'unknown_charge', reason: 'timed_out' });
});

test.each([
  ['ENOTFOUND', 'failed_retryable', 'unreachable'],
  ['ECONNREFUSED', 'failed_retryable', 'unreachable'],
  ['EHOSTUNREACH', 'failed_retryable', 'unreachable'],
  ['CERT_HAS_EXPIRED', 'failed_retryable', 'unreachable'],
  ['ERR_TLS_CERT_ALTNAME_INVALID', 'failed_retryable', 'unreachable'],
  ['ECONNRESET', 'unknown_charge', 'connection_lost'],
  ['UND_ERR_SOCKET', 'unknown_charge', 'connection_lost'],
])('reads the network error %s', async (code, kind, reason) => {
  const cause = Object.assign(new Error('network'), { code });
  const outcome = await openWithFetch(() =>
    Promise.reject(new TypeError('fetch failed', { cause })),
  );

  expect(outcome).toMatchObject({ kind, reason });
  expect(outcome).toMatchObject(
    kind === 'unknown_charge' ? { mayRepeat: true } : { retryAfterMs: 30_000, countsAsSend: false },
  );
});

test.each([
  ['a page of HTML', '<html>'],
  ['a body over the limit', JSON.stringify('x'.repeat(2 * 1024 * 1024))],
])('charges for %s', async (_, body) => {
  const headers = { 'X-Treg-Cost-Micro': '990' };
  const outcome = openWithFetch(() => Promise.resolve(new Response(body, { headers })));

  await expect(outcome).resolves.toMatchObject({
    kind: 'failed_final',
    reason: 'answer_unreadable',
    charge: { micros: 990, source: 'treg' },
  });
});

test.each([
  [502, 0, { kind: 'failed_final', reason: 'provider_failed', charge: { micros: 0 } }],
  [424, 990, { kind: 'failed_final', reason: 'provider_failed', charge: { micros: 990 } }],
  [500, undefined, { kind: 'unknown_charge', reason: 'cost_missing', mayRepeat: false }],
  [404, undefined, { kind: 'not_found', charge: { micros: 990, source: 'assumed' } }],
  [404, 0, { kind: 'not_found', charge: { micros: 0, source: 'treg' } }],
  [200, 1200, { kind: 'failed_final', reason: 'answer_unreadable', charge: { micros: 1200 } }],
])('reads a provider status %d with cost %j', async (status, costMicros, expected) => {
  const { events, lookUp, treg } = openTestClient();
  const answer = { kind: 'provider', status, body: {} } as const;
  treg.script(crawlEmail, [costMicros === undefined ? answer : { ...answer, costMicros }]);

  await expect(lookUp()).resolves.toMatchObject(expected);
  expect(events.some(({ event }) => event === 'treg_charged_over_maximum')).toBe(
    costMicros === 1200,
  );
});

test('takes an answer treg calls empty as a miss, unless it has a value', async () => {
  const headers = { 'X-Treg-Cost-Micro': '0', 'X-Treg-Result-State': 'empty' };
  const respond = (body: unknown) =>
    openWithFetch(() => Promise.resolve(Response.json(body, { headers })));

  await expect(respond({ note: 'nothing here' })).resolves.toMatchObject({ kind: 'not_found' });
  await expect(respond(foundAda.body)).resolves.toMatchObject({ kind: 'found', value });
});

test('does not blame our token when the provider refuses its own', async () => {
  const headers = {
    'X-Treg-Cost-Micro': '0',
    'X-Treg-Upstream-Failed': '1',
    'X-Treg-Served-Via': 'x'.repeat(300),
  };
  const outcome = await openWithFetch(() =>
    Promise.resolve(Response.json({ error: 'invalid_token' }, { status: 401, headers })),
  );

  expect(outcome).toMatchObject({ kind: 'failed_final', reason: 'provider_failed' });
  expect(outcome.trace.servedVia).toHaveLength(200);
});

test.each([402, 418, 429])('counts a slow down with status %d as a send', async (status) => {
  const { lookUp, treg } = openTestClient();
  const endpointId = 'trykitt.people.email.find';
  treg.script(endpointId, [{ kind: 'provider', status, body: {} }]);

  await expect(lookUp({ endpointId, maximumMicros: 5000 })).resolves.toMatchObject({
    kind: 'failed_retryable',
    reason: 'provider_throttled',
    retryAfterMs: 3000,
    countsAsSend: true,
  });
});

test('takes a bad request as a miss only when it was free', async () => {
  const { lookUp, treg } = openTestClient();
  const endpointId = 'dropleads.people.enrich';
  const answer = { kind: 'provider', status: 400, body: {} } as const;
  treg.script(endpointId, [
    { ...answer, costMicros: 0 },
    { ...answer, costMicros: 3600 },
    { kind: 'refusal', status: 400, code: 'catalog_parameter_invalid' },
  ]);
  const ask = (lookupId: string) => lookUp({ endpointId, lookupId, maximumMicros: 3600 });

  await expect(ask('one')).resolves.toMatchObject({ kind: 'not_found' });
  await expect(ask('two')).resolves.toMatchObject({
    reason: 'provider_failed',
    charge: { micros: 3600 },
  });
  await expect(ask('three')).resolves.toMatchObject({ reason: 'source_error' });
});

test('charges for somebody else without giving their value', async () => {
  const { lookUp, treg } = openTestClient();
  treg.script(crawlEmail, [
    { ...foundAda, body: { data: { ...foundAda.body.data, name: 'Bob Example' } } },
  ]);

  await expect(lookUp()).resolves.toMatchObject({
    kind: 'failed_final',
    reason: 'rejected',
    charge: { micros: 990, source: 'treg' },
  });
});

test('skips a source whose price rose above the maximum', async () => {
  const { lookUp, treg } = openTestClient();

  await expect(lookUp({ maximumMicros: 989 })).resolves.toMatchObject({
    kind: 'failed_final',
    reason: 'source_unavailable',
    charge: { micros: 0 },
  });
  expect(sumCosts(treg)).toBe(0);
});

test('finds a company domain without paying, and without a call when it has one', async () => {
  const { client, requests, treg } = openTestClient();
  const workspaceId = 'workspace-1';

  await expect(
    client.findCompanyDomain({ workspaceId, company: 'Amber Analytics GmbH' }),
  ).resolves.toMatchObject({ kind: 'found', value: { value: 'amber-analytics.example' } });
  await expect(
    client.findCompanyDomain({ workspaceId, company: 'https://www.acme.example' }),
  ).resolves.toMatchObject({ kind: 'found', value: { value: 'acme.example' } });
  expect(requests).toHaveLength(1);
  expect(sumCosts(treg)).toBe(0);
});

test.each([
  ['valid', 'verified'],
  ['invalid', 'unverified'],
  ['disposable', 'unverified'],
  ['catch_all', 'unverified'],
  ['unknown', 'no_status'],
])('reads an email check of %s', async (result, verification) => {
  const { client, treg } = openTestClient();
  const endpointId = 'millionphones.people.email.verify';
  treg.script(endpointId, [{ kind: 'provider', status: 200, body: { result }, costMicros: 750 }]);
  const request = { workspaceId: 'workspace-1', lookupId: 'check', email: 'Ada@acme.example' };

  await expect(client.verifyEmail(request)).resolves.toMatchObject({
    kind: 'found',
    value: verification,
    charge: { micros: 750 },
  });
});

test('checks an email with the spare source only when the main one is out', async () => {
  const { client, treg } = openTestClient();
  treg.script('millionphones.people.email.verify', [
    { kind: 'refusal', status: 503, code: 'provider_capacity_unavailable' },
  ]);
  treg.script('millionverifier.people.email.verify', [
    { kind: 'provider', status: 200, body: { result: 'ok' }, costMicros: 1780 },
  ]);
  const request = { workspaceId: 'workspace-1', lookupId: 'check', email: 'ada@acme.example' };

  await expect(client.verifyEmail(request)).resolves.toMatchObject({
    value: 'verified',
    charge: { micros: 1780 },
  });
  await expect(client.verifyEmail({ ...request, email: 'ada' })).resolves.toMatchObject({
    reason: 'missing_input',
  });
});

test('logs no token, input or value', async () => {
  const { events, lookUp, treg } = openTestClient();
  const message = 'Ada Example at acme.example, secret-token';
  treg.script(crawlEmail, [
    foundAda,
    { kind: 'refusal', status: 429, code: message, details: { message } },
    { kind: 'provider', status: 502, body: { message } },
    { kind: 'drop' },
  ]);
  const outcomes = [
    await lookUp({ lookupId: 'one' }),
    await lookUp({ lookupId: 'two' }),
    await lookUp({ lookupId: 'three' }),
    await lookUp({ lookupId: 'four' }),
  ];

  expect(events).toHaveLength(4);
  expect(JSON.stringify([events, outcomes.slice(1)])).not.toMatch(/\bada\b|example|secret/i);
  expect(events[0]).toEqual({
    level: 'info',
    event: 'treg_found',
    endpointId: crawlEmail,
    workspaceId: 'workspace-1',
    status: 200,
    code: null,
    tregCallId: outcomes[0]?.trace.tregCallId,
    durationMs: 0,
  });
});

test('refuses a token that cannot be sent, without printing it', () => {
  expect(() => openTestClient({ token: 'secret\nvalue' })).toThrow(/^(?!.*secret).*token.*$/);
});

test('gives equal lookups equal hashes', () => {
  const inputs = { name: 'Ada Example', domain: 'https://www.ACME.example' };

  expect(hashLookupInput(crawlEmail, inputs)).toMatch(/^[0-9a-f]{64}$/);
  expect(hashLookupInput(crawlEmail, inputs)).toBe(hashLookupInput(crawlEmail, ada));
  expect(hashLookupInput('tomba.people.email.find', ada)).not.toBe(
    hashLookupInput(crawlEmail, ada),
  );
  expect(hashLookupInput('blitzapi.people.phone.find', ada)).toBeNull();
  expect(tokenFingerprint('sample')).toMatch(/^[0-9a-f]{16}$/);
});

test('reports spending by workspace and checks prices', async () => {
  const { client, lookUp, requests, treg } = openTestClient();
  treg.script(crawlEmail, [foundAda, foundAda]);
  await lookUp({ lookupId: 'one' });
  await lookUp({ lookupId: 'two', workspaceId: 'workspace-2' });

  await expect(client.readSpendByWorkspace('2026-12-26')).resolves.toEqual({
    microsByWorkspace: new Map([
      ['workspace-1', 990],
      ['workspace-2', 990],
    ]),
    untaggedMicros: 0,
  });
  await expect(client.readPrice(crawlEmail)).resolves.toEqual({
    kind: 'price',
    priceMicros: 990,
    isBlocked: false,
    isSuperseded: false,
    isSynchronous: true,
  });
  expect(requests.at(-1)?.headers.has('X-Treg-Token')).toBe(false);
  await expect(client.readPrice('gone')).resolves.toEqual({ kind: 'unreadable' });
});
