import { createServer } from 'node:http';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, test, vi } from 'vitest';
import { createTregClient } from '../src/treg/index.ts';
import type { TregSettings } from '../src/treg/index.ts';
import {
  ada,
  crawlEmail,
  foundAda,
  now,
  openTestClient,
  readFound,
  sumCosts,
} from './open-test-client.ts';

const workspaceId = 'workspace-1';

afterEach(() => {
  vi.restoreAllMocks();
});

function shortenTimeouts(milliseconds: number) {
  const createTimeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => createTimeout(milliseconds));
}

function openClient(fetch: TregSettings['fetch'], url = 'https://treg.example') {
  return createTregClient({
    url,
    token: 'secret-token',
    now: () => now,
    fetch,
    log: () => undefined,
  });
}

function lookUpWith(fetch: TregSettings['fetch'], url?: string) {
  return openClient(fetch, url).lookUp({
    endpointId: crawlEmail,
    output: 'work_email',
    inputs: ada,
    workspaceId,
    lookupId: 'lookup-1',
    maximumMicros: 990,
  });
}

function refuseReplay(details: Readonly<Record<string, unknown>>) {
  return Response.json(
    { error: 'idempotency_response_lost', ...details },
    { status: 410, headers: { 'X-Treg-Error': '1' } },
  );
}

test.each([
  ['cannot be reached', () => Promise.reject(Object.assign(new Error(), { code: 'ENOTFOUND' }))],
  ['loses the connection', () => Promise.reject(new TypeError('fetch failed'))],
  ['fails', () => Promise.resolve(new Response('', { status: 503 }))],
  [
    'is busy',
    () =>
      Promise.resolve(
        Response.json({ error: 'share_busy' }, { status: 429, headers: { 'X-Treg-Error': '1' } }),
      ),
  ],
  [
    'is refused',
    () =>
      Promise.resolve(
        Response.json({ error: 'internal' }, { status: 500, headers: { 'X-Treg-Error': '1' } }),
      ),
  ],
  [
    'refuses the token',
    () => Promise.resolve(Response.json({ error: 'invalid_token' }, { status: 401 })),
  ],
])('keeps a lost answer as an unknown charge when recovery %s', async (_, recover) => {
  const outcome = await lookUpWith(({ url }) =>
    url.includes('/calls/') ? recover() : Promise.resolve(refuseReplay({ call_id: 'paid' })),
  );

  expect(outcome).toEqual({
    kind: 'unknown_charge',
    reason: 'answer_lost',
    mayRepeat: false,
    trace: { tregCallId: 'paid', servedVia: null },
  });
});

test('keeps the charge of a lost answer when only the charge can be read', async () => {
  const outcome = await lookUpWith(({ url }) => {
    if (url.endsWith('/calls/paid')) {
      return Promise.resolve(Response.json({ charged_micro: 990 }));
    }
    return Promise.resolve(
      url.includes('/calls/')
        ? Response.json({ error: 'internal' }, { status: 500, headers: { 'X-Treg-Error': '1' } })
        : refuseReplay({ call_id: 'paid' }),
    );
  });

  expect(outcome).toMatchObject({
    kind: 'failed_final',
    charge: { micros: 990, source: 'treg' },
  });
});

test.each(['..', '', '\ud800', 'a/b', 'x'.repeat(201)])(
  'never asks for a call named %j',
  async (callId) => {
    const urls: string[] = [];
    const outcome = await lookUpWith(({ url }) => {
      urls.push(url);
      return Promise.resolve(refuseReplay({ call_id: callId }));
    });

    expect(outcome).toMatchObject({
      reason: 'answer_lost',
      mayRepeat: false,
      trace: { tregCallId: null },
    });
    expect(urls).toHaveLength(1);
  },
);

test('does not repeat a slow down that was charged', async () => {
  const { lookUp, treg } = openTestClient();
  const endpointId = 'trykitt.people.email.find';
  treg.script(endpointId, [{ kind: 'provider', status: 429, body: {}, costMicros: 5000 }]);

  await expect(lookUp({ endpointId, maximumMicros: 5000 })).resolves.toMatchObject({
    kind: 'failed_final',
    reason: 'provider_failed',
    charge: { micros: 5000, source: 'treg' },
  });
  expect(sumCosts(treg)).toBe(5000);
});

test('does not check an email again after losing the answer of the spare source', async () => {
  const { client, treg } = openTestClient();
  treg.script('millionphones.people.email.verify', [
    { kind: 'refusal', status: 503, code: 'provider_capacity_unavailable' },
  ]);
  treg.script('millionverifier.people.email.verify', [{ kind: 'answer_then_drop' }]);

  await expect(
    client.verifyEmail({ workspaceId, lookupId: 'check', email: 'ada@acme.example' }),
  ).resolves.toMatchObject({ kind: 'unknown_charge', mayRepeat: false });
});

test.each(['EHOSTUNREACH', 'ERR_SSL_DECRYPTION_FAILED_OR_BAD_RECORD_MAC'])(
  'does not take an answer broken off by %s for a lookup that was never sent',
  async (code) => {
    const outcome = await lookUpWith(() =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(Object.assign(new Error('network'), { code }));
            },
          }),
        ),
      ),
    );

    expect(outcome).toMatchObject({ kind: 'unknown_charge', reason: 'connection_lost' });
  },
);

test('does not take a route lost while waiting for a lookup that was never sent', async () => {
  const cause = Object.assign(new Error('network'), { code: 'EHOSTUNREACH', syscall: 'read' });
  const outcome = await lookUpWith(() => Promise.reject(new TypeError('fetch failed', { cause })));

  expect(outcome).toMatchObject({ kind: 'unknown_charge', reason: 'connection_lost' });
});

test('stops waiting for a stalled body even after the garbage collector ran', async () => {
  shortenTimeouts(1000);
  setFlagsFromString('--expose_gc');
  const collectGarbage: unknown = runInNewContext('gc');
  if (typeof collectGarbage !== 'function') {
    throw new Error('The garbage collector cannot be started.');
  }
  const server = createServer((_, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.write('{');
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' ? (address?.port ?? 0) : 0;
  const collecting = setInterval(() => {
    Reflect.apply(collectGarbage, undefined, []);
  }, 50);
  const giveUp = new Promise((resolve) => {
    setTimeout(resolve, 20_000, 'still waiting');
  });
  const outcome = await Promise.race([lookUpWith(fetch, `http://127.0.0.1:${port}`), giveUp]);
  clearInterval(collecting);
  server.closeAllConnections();
  server.close();

  expect(outcome).toMatchObject({ kind: 'unknown_charge', reason: 'timed_out' });
});

test.each(['constructor', '__proto__'])(
  'does not take the check result %j for a status',
  async (result) => {
    const { client, treg } = openTestClient();
    treg.script('millionphones.people.email.verify', [
      { kind: 'provider', status: 200, body: { result }, costMicros: 750 },
    ]);

    await expect(
      client.verifyEmail({ workspaceId, lookupId: 'check', email: 'ada@acme.example' }),
    ).resolves.toMatchObject({ kind: 'failed_final', reason: 'answer_unreadable' });
  },
);

test('does not log what a provider wrote in its answer', async () => {
  const { events, lookUp, treg } = openTestClient();
  treg.script(crawlEmail, [
    { kind: 'provider', status: 502, body: { error: 'ada_example' }, costMicros: 0 },
  ]);
  await lookUp();

  expect(events).toMatchObject([{ status: 502, code: null }]);
});

test('drops characters the database cannot store', async () => {
  const { client, lookUp, treg } = openTestClient();
  treg.script('crawl4ai.people.enrich', [
    { ...foundAda, body: { data: { name: 'Ada Example', title: 'Head\0 of Sales' } } },
  ]);
  treg.script('dropleads.people.search', [
    {
      kind: 'provider',
      status: 200,
      costMicros: 0,
      body: { data: { leads: [{ fullName: 'Ada\0 Example', title: '\0' }], total: 1 } },
    },
  ]);
  const title = await lookUp({ endpointId: 'crawl4ai.people.enrich', output: 'job_title' });
  const page = await client.searchPeople({
    workspaceId,
    filters: { countries: ['Germany'] },
    page: 1,
    purpose: 'preview',
  });

  expect(readFound(title).value).toBe('Head of Sales');
  expect(readFound(page).people).toMatchObject([{ name: 'Ada Example', jobTitle: '' }]);
});

test.each(['hunter.domain-finder', 'getleadsio.companies.enrich'] as const)(
  'does not take a nameless company from %s for one without letters',
  async (endpointId) => {
    const { lookUp, treg } = openTestClient();
    const body = {
      data: [{ domain: 'other.example', email_count: 900 }],
      found: true,
      company: { org_domain: 'other.example' },
    };
    treg.script(endpointId, [{ kind: 'provider', status: 200, body, costMicros: 0 }]);

    const outcome = await lookUp({ endpointId, inputs: { company: '***' }, maximumMicros: 900 });
    expect(outcome.kind).not.toBe('found');
  },
);
