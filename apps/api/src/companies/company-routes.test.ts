import { randomUUID } from 'node:crypto';
import {
  claimDataSource,
  findListBuild,
  findOpenPreview,
  readListBuild,
  saveCompanyCount,
} from '@swift-wing/database';
import {
  companyPreviewSchema,
  createdSchema,
  gulfCountries,
  listBuilderSchema,
  listPageSchema,
} from '@swift-wing/shared';
import type { FoundCompany } from '@swift-wing/shared';
import { afterEach, expect, test } from 'vitest';
import { openListApi } from '../../tests/open-list-api.ts';

const { database, signals, temporal, openWorkspace } = await openListApi({ longestWaitMs: 600 });
const missing = { status: 404, body: { error: 'This list does not exist.' } };
const invalid = { status: 400, body: { error: 'The request is not valid.' } };

const rose: FoundCompany = {
  domain: 'rose.example',
  name: 'متجر الورد',
  country: 'SA',
  isCountryKnown: true,
  technologies: ['salla'],
  hasEmail: true,
  hasPhone: false,
  hasFewProducts: false,
};

afterEach(() => {
  signals.length = 0;
  temporal.isReachable = true;
  temporal.onSignal = () => Promise.resolve();
});

function describeQuery(change: object = {}) {
  return {
    technologies: ['salla', 'zid'],
    without: [],
    match: 'any',
    countries: gulfCountries,
    includeUnknownCountry: true,
    seenWithinDays: 180,
    contact: 'any',
    needsProducts: false,
    ...change,
  };
}

function describeList(change: object = {}) {
  return {
    source: 'technology',
    requestId: randomUUID(),
    name: 'Stores',
    query: describeQuery(),
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    companyCount: 100,
    ...change,
  };
}

async function finishSearch(workflowId: string) {
  const hashStart = workflowId.split('-').at(-2) ?? '';
  const { rows } = await database.$client.query<{ query_hash: string; attempt: number }>(
    'select query_hash, attempt from company_previews where starts_with(query_hash, $1)',
    [hashStart],
  );
  const { attempt = 0, query_hash: queryHash = '' } = rows[0] ?? {};
  const { searchId = '' } = (await findOpenPreview(database, { queryHash, attempt })) ?? {};
  await saveCompanyCount(database, {
    ...{ queryHash, attempt, searchId, costMicros: 48_000 },
    ...{ matchCount: 2345, unknownCountryCount: 6700, isExact: true, companies: [rose] },
  });
}

test('counts the stores once for everybody and shows both numbers', async () => {
  const workspace = await openWorkspace();
  temporal.onSignal = finishSearch;
  const search = (change?: object) => ({ query: describeQuery(change) });
  const send = (body: object) =>
    workspace.read(companyPreviewSchema, 'POST', '/companies/search', body);

  const first = await send(search());

  expect(first).toMatchObject({
    status: 'done',
    matchCount: 2345,
    unknownCountryCount: 6700,
    companies: [rose],
  });
  const other = await openWorkspace();
  const second = await other.read(companyPreviewSchema, 'POST', '/companies/search', search());
  expect(second).toEqual({ ...first, id: second.id });
  expect(await send(search({ contact: 'email' }))).toMatchObject({ matchCount: 2345 });
  expect(signals).toHaveLength(1);
  const path = `/companies/search/${first.id}`;
  expect(await workspace.read(companyPreviewSchema, 'GET', path)).toEqual(first);
  expect(await other.send('GET', path)).toEqual(missing);
  expect(await workspace.send('GET', '/companies/search/one')).toEqual(missing);
});

test('answers that it is still counting', async () => {
  const workspace = await openWorkspace();
  const query = describeQuery({ technologies: ['zid'] });

  const preview = await workspace.read(companyPreviewSchema, 'POST', '/companies/search', {
    query,
  });

  expect(preview).toEqual({ status: 'counting', id: preview.id });
  expect(signals).toHaveLength(1);
});

test('says why it cannot count', async () => {
  const workspace = await openWorkspace();
  const send = (query: object = describeQuery({ technologies: ['shopify'] })) =>
    workspace.send('POST', '/companies/search', { query });

  temporal.isReachable = false;
  expect(await send()).toEqual({
    status: 503,
    body: { error: 'We could not count the companies. Try again.' },
  });
  expect(await send(describeQuery({ technologies: [] }))).toEqual(invalid);
  expect(await send(describeQuery({ technologies: ['shopify'], without: ['zid'] }))).toEqual(
    invalid,
  );
  await claimDataSource(database, { mode: 'off', at: new Date() });
  try {
    const refusal = {
      status: 503,
      body: {
        error: 'Finding companies is not set up on this server.',
        code: 'search_not_set_up',
      },
    };
    expect(await send()).toEqual(refusal);
    expect(await workspace.send('POST', '/lists', describeList())).toEqual(refusal);
  } finally {
    await claimDataSource(database, { mode: 'sample', at: new Date() });
  }
});

test('allows sixty new searches a day', async () => {
  const workspace = await openWorkspace();
  temporal.isReachable = false;
  const choices = [30, 90, 180, 365].flatMap((seenWithinDays) =>
    ['SA', 'AE', 'KW', 'QA', 'BH', 'OM', 'EG', 'MA', 'JO', 'TN', 'IQ', 'LB', 'DE', 'FR', 'IT', 'ES']
      .slice(0, 16)
      .map((country) => ({ seenWithinDays, countries: [country], technologies: ['opencart'] })),
  );
  const statuses: number[] = [];
  for (const choice of choices.slice(0, 61)) {
    const { status } = await workspace.send('POST', '/companies/search', {
      query: describeQuery(choice),
    });
    statuses.push(status);
  }

  expect(statuses.slice(0, 60)).not.toContain(429);
  expect(statuses.at(-1)).toBe(429);
});

test('starts exactly one list of companies when the button is pressed twice', async () => {
  const workspace = await openWorkspace(1_000_000);
  const list = describeList();

  const answers = await Promise.all([
    workspace.read(createdSchema, 'POST', '/lists', list),
    workspace.read(createdSchema, 'POST', '/lists', list),
  ]);

  expect(answers[0]).toEqual(answers[1]);
  expect(new Set(signals).size).toBe(1);
  const buildId = signals[0]?.replace('list-build-', '') ?? '';
  expect(await readListBuild(database, buildId)).toMatchObject({
    kind: 'companies',
    requestedCount: 100,
    query: { technologies: ['salla', 'zid'] },
  });
  expect(await workspace.read(listPageSchema, 'GET', '/lists')).toMatchObject({
    totalCount: 1,
    lists: [{ source: 'technology', activity: { state: 'adding', done: 0, total: 100 } }],
  });
  expect(await workspace.read(listBuilderSchema, 'GET', '/lists/builder')).toMatchObject({
    creditsLeft: 80,
  });
});

test('adds companies to a list of its own', async () => {
  const workspace = await openWorkspace(100_000);
  const { id } = await workspace.read(createdSchema, 'POST', '/lists', { name: 'Prospects' });
  const path = `/lists/${id}/companies`;

  expect(await workspace.send('POST', path, describeList())).toEqual({
    status: 409,
    body: {
      error: 'You have 10 credits left. Add fewer companies, or get more credits.',
      code: 'not_enough_credits',
    },
  });
  expect(await workspace.send('POST', path, describeList({ companyCount: 50 }))).toEqual({
    status: 201,
    body: { id },
  });
  expect(
    await findListBuild(database, { workspaceId: workspace.workspaceId, sheetId: id }),
  ).toMatchObject({ status: 'running', requestedCount: 50, companies: { goneCount: 0 } });
  expect(await workspace.send('POST', path, describeList({ companyCount: 1 }))).toMatchObject({
    status: 409,
    body: { code: 'already_adding' },
  });
  expect(await (await openWorkspace()).send('POST', path, describeList())).toEqual(missing);
});
