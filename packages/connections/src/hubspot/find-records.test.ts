import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { HubspotQuestion, HubspotRecords } from '../destination.ts';
import { startSignIn } from '../sign-in.ts';
import { startFakeSession } from '../testing/start-fake-session.ts';
import type { FakeSession } from '../testing/start-fake-session.ts';

const companiesScope = 'crm.objects.companies.read';
const contactsPath = /contacts\/batch\/read$/;
const searchPath = /companies\/search$/;

let session: FakeSession;
let accessToken = '';

beforeAll(async () => {
  session = await startFakeSession();
  accessToken = (await session.signIn('hubspot')).tokens.accessToken;
});

beforeEach(() => {
  session.fake.clearInterruptions();
  session.fake.changeSignIn('hubspot', { withheldScopes: [] });
  session.fake.contacts.clear();
  session.fake.companies.length = 0;
  session.fake.contactLinks.length = 0;
  session.fake.requests.length = 0;
});

afterAll(async () => {
  await session.fake.stop();
});

function addContact(email: string, properties: Record<string, string> = {}) {
  session.fake.contacts.set(email, { email, lifecyclestage: 'lead', ...properties });
}

function find(question: Partial<HubspotQuestion>) {
  return session.hubspot.findRecords({ accessToken, emails: [], domains: [], ...question });
}

function list({ companies, people }: HubspotRecords) {
  const write = (records: HubspotRecords['people']) =>
    Object.fromEntries([...records].map(([key, { isCustomer }]) => [key, isCustomer]));
  return { people: write(people), companies: write(companies) };
}

test('tells customers, other contacts and strangers apart', async () => {
  addContact('ada@engines.example', { lifecyclestage: 'customer' });
  addContact('bea@pumps.example');
  addContact('cy@valves.example', { lifecyclestage: '143802119' });
  const emails = ['Ada@Engines.example', 'bea@pumps.example', 'cy@valves.example', 'dee@x.example'];
  expect(list(await find({ emails }))).toEqual({
    people: {
      'ada@engines.example': true,
      'bea@pumps.example': false,
      'cy@valves.example': false,
    },
    companies: {},
  });
});

test('a contact counts as a customer through any of its companies', async () => {
  addContact('bea@pumps.example');
  addContact('cy@valves.example');
  session.fake.companies.push(
    { domain: 'pumps.example' },
    { domain: 'pumps-group.example', stage: 'customer' },
    { domain: 'valves.example', stage: 'opportunity' },
  );
  session.fake.contactLinks.push(
    { email: 'bea@pumps.example', domain: 'pumps.example' },
    { email: 'bea@pumps.example', domain: 'pumps-group.example' },
    { email: 'cy@valves.example', domain: 'valves.example' },
  );
  const { people } = list(await find({ emails: ['bea@pumps.example', 'cy@valves.example'] }));
  expect(people).toEqual({ 'bea@pumps.example': true, 'cy@valves.example': false });
});

test('finds a contact by another of its addresses', async () => {
  addContact('ada@engines.example', {
    lifecyclestage: 'customer',
    hs_additional_emails: 'ada@old.example;a.lovelace@engines.example',
  });
  const { people } = list(await find({ emails: ['ada@old.example'] }));
  expect(people).toMatchObject({ 'ada@old.example': true });
});

test('finds companies by website address, in short searches', async () => {
  session.fake.companies.push(
    { domain: 'engines.example', stage: 'customer' },
    { domain: 'pumps.example' },
    { domain: 'pumps.example', stage: 'customer' },
    { domain: 'valves.example' },
  );
  const strangers = Array.from(
    { length: 28 },
    (_, index) => `${'long'.repeat(50)}${index}.example`,
  );
  const domains = ['Engines.example', 'pumps.example', 'valves.example', ...strangers];
  expect(list(await find({ domains }))).toEqual({
    people: {},
    companies: { 'engines.example': true, 'pumps.example': true, 'valves.example': false },
  });
  expect(session.fake.requests).toHaveLength(3);
});

test('asks for a hundred companies in one search, and for more in no more than five a second', async () => {
  const name = (length: number) => (index: number) =>
    `${'n'.repeat(length)}${String(index)}.example`;
  const makeDomains = (count: number, length: number) =>
    Array.from({ length: count }, (_, index) => name(length)(index));
  await find({ domains: makeDomains(100, 9) });
  expect(session.fake.requests).toHaveLength(1);

  session.fake.requests.length = 0;
  const startedAt = performance.now();
  await find({ domains: makeDomains(40, 200) });
  expect(session.fake.requests).toHaveLength(4);
  expect(performance.now() - startedAt).toBeGreaterThan(3 * 200);
});

test('reads every page of a search', async () => {
  session.fake.companies.push(...Array.from({ length: 250 }, () => ({ domain: 'pumps.example' })), {
    domain: 'pumps.example',
    stage: 'customer',
  });
  const { companies } = list(await find({ domains: ['pumps.example'] }));
  expect(companies).toEqual({ 'pumps.example': true });
  expect(session.fake.requests).toHaveLength(2);
});

test('asks nothing about nobody', async () => {
  expect(list(await find({}))).toEqual({ people: {}, companies: {} });
  expect(session.fake.requests).toEqual([]);
});

test('never takes a missing answer for a stranger', async () => {
  const ask = () => find({ emails: ['ada@engines.example'], domains: ['engines.example'] });
  const problem = { status: 'error', category: 'INTERNAL_ERROR', context: {} };
  const incomplete = { status: 'COMPLETE', results: [], numErrors: 1, errors: [problem] };
  const answers = [
    { answer: { status: 207, body: incomplete }, code: 'INTERNAL_ERROR' },
    {
      answer: { status: 200, body: { status: 'PROCESSING', results: [] } },
      code: 'unexpected_answer',
    },
    { answer: { status: 502 }, code: undefined },
    { answer: 'connection_lost' as const, code: 'connection_lost' },
  ];
  for (const { answer, code } of answers) {
    session.fake.interrupt({ platform: 'hubspot', path: contactsPath, answer });
    await expect(ask()).rejects.toMatchObject({ kind: 'temporary', platformCode: code });
  }
});

test('tells a value that is refused for good from an answer that is late', async () => {
  const body = {
    ...{ status: 'COMPLETE', results: [], numErrors: 1 },
    errors: [{ status: 'error', category: 'VALIDATION_ERROR', context: {} }],
  };
  for (const answer of [
    { status: 400, body: { category: 'VALIDATION_ERROR' } },
    { status: 207, body },
  ]) {
    session.fake.interrupt({ platform: 'hubspot', path: contactsPath, answer });
    await expect(find({ emails: ['ada@engines.example'] })).rejects.toMatchObject({
      ...{ kind: 'refused', platformCode: 'VALIDATION_ERROR' },
    });
  }
});

test('waits a second after too many searches, and longer after other limits', async () => {
  const body = { status: 'error', category: 'RATE_LIMITS', policyName: 'SECONDLY' };
  const answer = { status: 429, body };
  session.fake.interrupt({ platform: 'hubspot', path: searchPath, answer });
  await expect(find({ domains: ['engines.example'] })).rejects.toMatchObject({
    ...{ kind: 'rate_limited', platformCode: 'SECONDLY', retryAfterMs: 1000 },
  });
  session.fake.interrupt({ platform: 'hubspot', path: contactsPath, answer });
  await expect(find({ emails: ['ada@engines.example'] })).rejects.toMatchObject({
    ...{ kind: 'rate_limited', retryAfterMs: undefined },
  });
});

test('asks for the companies as a permission that may be left out', async () => {
  const { url } = startSignIn({ oauth: session.hubspot.oauth, redirectUrl: 'http://localhost/a' });
  const query = new URL(url).searchParams;
  expect(query.get('optional_scope')).toBe(companiesScope);
  expect(query.get('scope')).not.toContain(companiesScope);
  expect(session.hubspot.oauth.requiredScopes).not.toContain(companiesScope);

  session.fake.changeSignIn('hubspot', { withheldScopes: [companiesScope] });
  const { tokens } = await session.signIn('hubspot');
  expect(tokens.scopes).not.toContain(companiesScope);
  await expect(
    session.hubspot.findRecords({
      ...{ accessToken: tokens.accessToken, emails: [], domains: ['engines.example'] },
    }),
  ).rejects.toMatchObject({ kind: 'no_permission' });
});

test('reads the permissions from the token when the answer does not name them', async () => {
  const { tokens } = await session.signIn('hubspot');
  session.fake.interrupt({
    platform: 'hubspot',
    path: /2026-09\/token$/,
    answer: {
      status: 200,
      body: {
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        expires_in: 1800,
      },
    },
  });
  const renewed = await session.hubspot.oauth.refresh({ refreshToken: tokens.refreshToken ?? '' });
  expect(renewed.scopes).toEqual(tokens.scopes);
  expect(renewed.scopes).toContain(companiesScope);
});
