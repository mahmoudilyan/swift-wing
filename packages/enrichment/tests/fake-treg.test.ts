import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { columnOutputs, isStoreField } from '@swift-wing/shared';
import { afterEach, expect, test, vi } from 'vitest';
import { createFakeTreg, sampleCompanies, samplePeople } from '../src/fake-treg/index.ts';
import { lookupEndpointIds, providerCatalog, readListPriceMicros } from '../src/index.ts';
import type { EnrichmentOutput, LookupEndpointId } from '../src/index.ts';
import { createTregClient } from '../src/treg/index.ts';
import type { TregClient } from '../src/treg/index.ts';
import { ada, crawlEmail, now, openTestClient, sumCosts } from './open-test-client.ts';

const linkedinPrefix = 'https://www.linkedin.com/in/';

afterEach(() => {
  vi.restoreAllMocks();
});

function buildRequest(
  path: string,
  { body, headers }: { body?: unknown; headers?: Record<string, string> } = {},
) {
  return new Request(`https://treg.example${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'X-Treg-Token': 'sample', 'X-Treg-Meta': 'workspace=one', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function runSteps(client: TregClient, output: EnrichmentOutput, index: number) {
  const person = samplePeople[index];
  for (const { endpointId, priceMicros } of providerCatalog[output]) {
    const outcome = await client.lookUp({
      endpointId,
      output,
      inputs: { linkedin_url: linkedinPrefix + (person?.slug ?? '') },
      workspaceId: 'workspace-1',
      lookupId: `${endpointId}-${index}`,
      maximumMicros: priceMicros,
    });
    if (outcome.kind === 'found') {
      return outcome.value.value;
    }
  }
  return null;
}

function findOutput(endpointId: LookupEndpointId) {
  const output = columnOutputs.find(
    (candidate): candidate is EnrichmentOutput =>
      !isStoreField(candidate) &&
      providerCatalog[candidate].some((step) => step.endpointId === endpointId),
  );
  if (output === undefined) {
    throw new Error(`${endpointId} fills no column.`);
  }
  return output;
}

test('knows 2,000 different people in 200 companies', () => {
  expect(samplePeople).toHaveLength(2000);
  expect(new Set(samplePeople.map(({ name }) => name)).size).toBe(2000);
  expect(new Set(samplePeople.map(({ slug }) => slug)).size).toBe(2000);
  expect(new Set(samplePeople.map(({ title }) => title)).size).toBe(25);
  expect(new Set(sampleCompanies.map(({ domain }) => domain)).size).toBe(200);
  expect(new Set(sampleCompanies.map(({ industry }) => industry)).size).toBe(12);
  expect(new Set(sampleCompanies.map(({ country }) => country)).size).toBe(10);
  expect(new Set(sampleCompanies.flatMap(({ technologies }) => technologies)).size).toBe(12);
  expect(samplePeople.filter(({ hasOptedOut }) => hasOptedOut)).toHaveLength(3);
  for (const { technologies } of sampleCompanies) {
    expect([1, 2, 3, 4]).toContain(technologies.length);
  }
});

test('uses only addresses and numbers that belong to nobody', () => {
  for (const { email, phone } of samplePeople) {
    expect(email).toMatch(/^[a-z]+\.[a-z]+@[a-z]+-[a-z]+\.example$/);
    expect(phone).toMatch(/^\+1 202 555 01\d\d$/);
  }
});

test('finds some values and misses others, the same ones every time', async () => {
  const people = Array.from({ length: 40 }, (_, index) => index);
  const run = async (output: EnrichmentOutput) => {
    const { client } = openTestClient();
    return Promise.all(people.map((index) => runSteps(client, output, index)));
  };
  const emails = await run('work_email');
  const titles = await run('job_title');
  const wrong = emails.filter(
    (email, index) => ![null, samplePeople[index]?.email].includes(email),
  );

  expect(wrong).toEqual([]);
  expect(emails).toContain(null);
  expect(emails.filter((email) => email !== null).length).toBeGreaterThan(10);
  expect(titles.filter((title) => title !== null).length).toBeGreaterThan(10);
  await expect(run('work_email')).resolves.toEqual(emails);
});

test('answers every endpoint in a form the client can read', async () => {
  const { client } = openTestClient();
  const kinds = new Map<LookupEndpointId, Set<string>>();
  for (const endpointId of lookupEndpointIds) {
    const outcomes = await Promise.all(
      samplePeople.slice(0, 24).map(({ company, name, slug }) =>
        client.lookUp({
          endpointId,
          output: findOutput(endpointId),
          inputs: {
            name,
            company: company.name,
            domain: company.domain,
            linkedin_url: linkedinPrefix + slug,
            country: 'SA',
            instagram: slug.replaceAll('-', '.'),
            tiktok: slug.replaceAll('-', '_'),
          },
          workspaceId: 'workspace-1',
          lookupId: `${endpointId}-${slug}`,
          maximumMicros: readListPriceMicros(endpointId),
        }),
      ),
    );
    kinds.set(endpointId, new Set(outcomes.map(({ kind }) => kind)));
  }

  for (const [endpointId, found] of kinds) {
    const isCompany = providerCatalog.company_domain.some((step) => step.endpointId === endpointId);
    expect([...found].sort(), endpointId).toEqual(isCompany ? ['found'] : ['found', 'not_found']);
  }
}, 20_000);

test('never makes up an address at a real company', async () => {
  const treg = createFakeTreg();
  const bodies = await Promise.all(
    Array.from({ length: 60 }, async (_, index) => {
      const response = await treg.handle(
        buildRequest(`/call/tomba.people.email.find?domain=acme.com&full_name=Ada+Example${index}`),
      );
      return response.text();
    }),
  );

  expect(bodies.some((body) => body.includes('@sample.example'))).toBe(true);
  expect(bodies.join()).not.toContain('acme.com');
});

test.each([
  ['miss.example', { kind: 'not_found' }],
  ['broken.example', { kind: 'failed_final', reason: 'provider_failed', charge: { micros: 0 } }],
  ['optedout.example', { kind: 'failed_final', reason: 'opted_out' }],
  ['nomoney.example', { kind: 'account_problem', reason: 'balance_empty' }],
])('treats %s in its own way', async (domain, expected) => {
  const { lookUp, treg } = openTestClient();
  for (const endpointId of ['crawl4ai.people.email.find', 'aiark.people.phone.find'] as const) {
    const maximumMicros = readListPriceMicros(endpointId);
    const inputs = { ...ada, domain };
    await expect(
      lookUp({ endpointId, inputs, maximumMicros, lookupId: endpointId }),
    ).resolves.toMatchObject(expected);
  }
  expect(sumCosts(treg)).toBe(0);
});

test('is busy twice and then answers', async () => {
  const { lookUp } = openTestClient();
  const ask = () => lookUp({ inputs: { ...ada, domain: 'busy.example' } });
  const outcomes = [await ask(), await ask(), await ask()];

  expect(outcomes.slice(0, 2)).toMatchObject([
    { reason: 'rate_limited' },
    { reason: 'rate_limited' },
  ]);
  expect(outcomes[2]?.kind).toMatch(/found/);
});

test('is slow without being wrong', async () => {
  const waits: number[] = [];
  const wait = (ms: number) => {
    waits.push(ms);
    return Promise.resolve();
  };
  const { lookUp } = openTestClient({ delayMs: 300, wait });
  const outcome = await lookUp({ inputs: { ...ada, domain: 'slow.example' } });

  expect(outcome.kind).toMatch(/found/);
  expect(waits).toEqual([300, 5000]);
});

test('never answers for a domain that times out', async () => {
  const createTimeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => createTimeout(30));
  const { lookUp } = openTestClient();

  await expect(lookUp({ inputs: { ...ada, domain: 'timeout.example' } })).resolves.toMatchObject({
    reason: 'timed_out',
  });
});

test('times out although nothing else holds on to the request', async () => {
  const createTimeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => createTimeout(200));
  setFlagsFromString('--expose-gc');
  const client = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    organizationId: 'org',
    now: () => now,
    fetch: createFakeTreg({ token: 'sample' }).handle,
    log: () => undefined,
  });
  const settled = vi.fn();
  void client
    .lookUp({
      endpointId: crawlEmail,
      output: 'work_email',
      inputs: { ...ada, domain: 'timeout.example' },
      workspaceId: 'workspace-1',
      lookupId: 'lookup-1',
      maximumMicros: 990,
    })
    .then(settled);
  const collecting = setInterval(() => {
    runInNewContext('gc()');
  }, 20);
  await vi
    .waitFor(() => {
      expect(settled).toHaveBeenCalledWith(expect.objectContaining({ reason: 'timed_out' }));
    }, 3000)
    .finally(() => {
      clearInterval(collecting);
    });
});

test('refuses a request treg would refuse', async () => {
  const treg = createFakeTreg();
  const email = '/call/crawl4ai.people.email.find';
  const inputs = '?name=Ada+Example&domain=acme.example';
  const cases = [
    [buildRequest(email + inputs, { headers: { 'X-Treg-Token': 'wrong' } }), 401, 'invalid_token'],
    [buildRequest(email + inputs, { headers: { 'X-Treg-Meta': 'one' } }), 422, 'metadata_invalid'],
    [
      buildRequest(email + inputs, { headers: { 'X-Treg-Route-Max-Cost': '0.000989' } }),
      402,
      'route_max_cost',
    ],
    [buildRequest(`${email}?name=Ada+Example`), 400, 'catalog_parameter_invalid'],
    [buildRequest(`${email + inputs}&extra=1`), 400, 'catalog_parameter_invalid'],
    [
      buildRequest(email, { body: { name: 'Ada Example', domain: 'acme.example' } }),
      400,
      'catalog_parameter_invalid',
    ],
    [
      buildRequest('/call/dropleads.people.search.count', {
        body: { filters: { titles: ['CEO'] } },
      }),
      400,
      'catalog_parameter_invalid',
    ],
    [buildRequest('/call/treg.people.email.find'), 404, 'target_not_found'],
    [buildRequest('/calls/unknown/result'), 404, 'call_not_found'],
  ] as const;

  for (const [request, status, code] of cases) {
    const response = await treg.handle(request);
    expect([response.status, response.headers.get('X-Treg-Error-Code')]).toEqual([status, code]);
    expect(response.headers.get('X-Treg-Error')).toBe('1');
  }
  expect(sumCosts(treg)).toBe(0);
  expect(() => {
    treg.script('unknown', []);
  }).toThrow('unknown');
});

test('gives every call the same answer while it is interrupted', async () => {
  const treg = createFakeTreg();
  const ask = async (name: string) => {
    const path = `/call/crawl4ai.people.email.find?name=${name}+Example&domain=acme.example`;
    const { headers, status } = await treg.handle(buildRequest(path));
    return [status, headers.get('X-Treg-Error-Code')];
  };

  treg.interrupt({ kind: 'refusal', status: 402, code: 'insufficient_balance' });
  expect(await ask('Ada')).toEqual([402, 'insufficient_balance']);
  expect(await ask('Grace')).toEqual([402, 'insufficient_balance']);
  expect(sumCosts(treg)).toBe(0);
  treg.interrupt(null);
  expect((await ask('Ada'))[1]).toBeNull();
});

test('answers one key once', async () => {
  let time = now.getTime();
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  const treg = createFakeTreg({ now: () => new Date(time), delayMs: 1, wait: () => opened });
  const ask = (name: string) =>
    treg.handle(
      buildRequest(`/call/tomba.people.email.find?domain=acme.example&full_name=${name}`, {
        headers: { 'Idempotency-Key': 'one' },
      }),
    );

  const first = ask('Ada+Example');
  await vi.waitFor(async () => {
    const running = await ask('Ada+Example');
    expect([running.status, running.headers.get('Retry-After')]).toEqual([409, '1']);
  });
  open();
  const body = await (await first).text();
  const replay = await ask('Ada+Example');
  expect(replay.headers.get('X-Treg-Idempotent-Replay')).toBe('true');
  await expect(replay.text()).resolves.toBe(body);
  expect((await ask('Bob+Example')).status).toBe(422);
  time += 24 * 60 * 60 * 1000;
  expect((await ask('Bob+Example')).headers.has('X-Treg-Idempotent-Replay')).toBe(false);
});

test('allows 60 searches a minute', async () => {
  const treg = createFakeTreg({ now: () => now });
  const body = { filters: { countries: ['Germany'] } };
  const ask = () => treg.handle(buildRequest('/call/dropleads.people.search.count', { body }));
  const statuses = [];
  for (let index = 0; index < 61; index += 1) {
    statuses.push((await ask()).status);
  }

  expect(statuses.filter((status) => status === 200)).toHaveLength(60);
  expect((await ask()).headers.get('Retry-After')).toBe('60');
});

test('looks a person up by name and company too', async () => {
  const { client } = openTestClient();
  const outcomes = await Promise.all(
    samplePeople.slice(0, 20).map(({ company, name, slug }) =>
      client.lookUp({
        endpointId: 'dropleads.people.enrich',
        output: 'job_title',
        inputs: { name, company: company.name },
        workspaceId: 'workspace-1',
        lookupId: slug,
        maximumMicros: 3600,
      }),
    ),
  );
  const titles = outcomes.map((outcome) => (outcome.kind === 'found' ? outcome.value.value : null));

  expect(titles.some((title) => title !== null)).toBe(true);
  titles.forEach((title, index) => {
    expect([null, samplePeople[index]?.title]).toContain(title);
  });
});
