import { randomUUID } from 'node:crypto';
import {
  findCredits,
  readListBuild,
  readPeopleSearch,
  savePeopleSearch,
  startListBuild,
  usageMonth,
} from '@swift-wing/database';
import { createFakeTreg, sampleCompanies, samplePeople } from '@swift-wing/enrichment/fake-treg';
import type { FakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient } from '@swift-wing/enrichment/treg';
import type { Rule, RuleGroup } from '@swift-wing/shared';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  createListWorkers,
  createWorkspace,
  listNames,
  listValues,
  openDatabase,
  searchFor,
} from '../../tests/open-lists.ts';
import { listBuild, peopleSearch } from '../workflows.ts';

const database = await openDatabase();
const companiesId = 'theirstack.companies.search';
const clayCompanies = sampleCompanies.filter((_company, index) => index % 9 === 0);
const clayDomains = new Set(clayCompanies.map(({ domain }) => domain));
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

function rule(field: Rule['field'], ...values: string[]): Rule {
  return { kind: 'rule', id: field, field, operator: 'any_of', values };
}

const clay = rule('company_uses', 'clay');

function openTreg(prepare?: (treg: FakeTreg) => void) {
  const token = 'test-token';
  let time = Date.now();
  const now = () => new Date((time += 1000));
  const treg = createFakeTreg({ token, now });
  prepare?.(treg);
  const client = createTregClient({
    ...{ url: 'https://treg.example', token, now },
    fetch: treg.handle,
    log: () => undefined,
  });
  return { treg, dataSource: { mode: 'sample' as const, treg: client, tokenFingerprint: 'test' } };
}

async function preview(rules: RuleGroup, prepare?: (treg: FakeTreg) => void) {
  const { dataSource, treg } = openTreg(prepare);
  const workspaceId = await createWorkspace(database);
  const saved = await savePeopleSearch(database, { workspaceId, rules });
  const searchId = saved.status === 'saved' ? saved.searchId : '';
  const { runUntil } = await createListWorkers(environment, { database, dataSource });
  await runUntil(() =>
    environment.client.workflow.execute(peopleSearch, {
      args: [searchId],
      taskQueue: 'people-search',
      workflowId: `people-search-${searchId}`,
    }),
  );
  const request = { workspaceId, searchId, leaveOutKnown: false, leaveOutDoNotContact: false };
  return { found: await readPeopleSearch(database, request), treg };
}

async function build(
  rules: RuleGroup,
  { companyLimit, peopleCount }: { companyLimit: number; peopleCount: number },
  prepare?: (treg: FakeTreg) => void,
) {
  const { dataSource, treg } = openTreg(prepare);
  const workspaceId = await createWorkspace(database, 50_000_000);
  const started = await startListBuild(database, {
    ...{ workspaceId, requestId: randomUUID(), destination: { name: 'Clay users' } },
    ...{ rules, leaveOutKnown: true, leaveOutDoNotContact: true, peopleCount, companyLimit },
    at: new Date(),
  });
  if (started.status !== 'started') {
    throw new Error(started.status);
  }
  const { buildId, listId } = started;
  const { runUntil } = await createListWorkers(environment, { database, dataSource });
  await runUntil(() =>
    environment.client.workflow.execute(listBuild, {
      args: [buildId],
      taskQueue: 'people-search',
      workflowId: `list-build-${buildId}`,
    }),
  );
  const pages = treg.calls.filter(({ endpointId }) => endpointId === companiesId);
  return {
    build: await readListBuild(database, buildId),
    companies: await listValues(database, { workspaceId, listId, columnName: 'Company' }),
    credits: await findCredits(database, { workspaceId, month: usageMonth(new Date()) }),
    names: await listNames(database, workspaceId, listId),
    pages,
  };
}

test('counts the companies, and shows people at the first one', async () => {
  const { found, treg } = await preview(searchFor(clay));

  const first = clayCompanies[0]?.name;
  expect(found).toMatchObject({
    ...{ status: 'done', isExact: true, advice: null },
    matchCount: clayCompanies.length,
    companyCount: clayCompanies.length,
  });
  const people = found?.status === 'done' ? found.people : [];
  expect(people.length).toBeGreaterThan(0);
  expect(new Set(people.map(({ company }) => company))).toEqual(new Set([first]));
  const paid = treg.calls.filter(({ costMicros }) => costMicros > 0);
  expect(paid).toMatchObject([{ endpointId: companiesId, costMicros: 27_000 }]);

  const again = await preview(searchFor({ ...clay, values: ['Clay'] }));
  expect(again.found).toMatchObject({ matchCount: clayCompanies.length });
  expect(again.treg.calls.every(({ endpointId }) => endpointId !== companiesId)).toBe(true);
});

test('says so when nobody knows the tool, and pays nothing', async () => {
  const { found, treg } = await preview(searchFor(rule('company_uses', 'Zzz tool')));

  expect(found).toMatchObject({ status: 'done', matchCount: 0, companyCount: 0, people: [] });
  expect(treg.calls.every(({ costMicros }) => costMicros === 0)).toBe(true);
});

test('names the tool as the rule that leaves nobody', async () => {
  const { found } = await preview(
    searchFor(rule('company_uses', 'Zzz tool'), rule('job_title', 'Head of Sales')),
  );

  expect(found).toMatchObject({ advice: { kind: 'rule', id: 'company_uses' } });
});

test('adds people at the companies, and charges each company once', async () => {
  const wanted = { companyLimit: 20, peopleCount: 10_000 };
  const expected = new Set(clayCompanies.slice(0, 20).map(({ name }) => name));

  const {
    build: finished,
    companies,
    credits,
    names,
    pages,
  } = await build(searchFor(clay), wanted);

  const everyone = samplePeople.filter(({ company }) => expected.has(company.name));
  expect(finished).toMatchObject({ status: 'finished', companyCount: 20 });
  expect(new Set(companies)).toEqual(new Set(everyone.map(({ company }) => company.name)));
  expect(pages).toHaveLength(2);
  expect(credits).toMatchObject({
    spentMicros: 20 * 50_000 + names.length * 1000,
    reservedMicros: 0,
  });
  expect(clayDomains.size).toBe(clayCompanies.length);
});

test('looks in no more companies once enough people are found', async () => {
  const {
    build: finished,
    credits,
    names,
    pages,
  } = await build(searchFor(clay), {
    companyLimit: 50,
    peopleCount: 5,
  });

  expect(names).toHaveLength(5);
  expect(pages).toHaveLength(1);
  expect(finished).toMatchObject({ status: 'finished', companyCount: 10 });
  expect(credits).toMatchObject({ spentMicros: 505_000, reservedMicros: 0 });
});

test('charges the companies also when nobody there fits', async () => {
  const nobody = rule('job_title', 'Lighthouse keeper of the moon');

  const {
    build: finished,
    credits,
    names,
  } = await build(searchFor(clay, nobody), {
    companyLimit: 12,
    peopleCount: 5,
  });

  expect(names).toEqual([]);
  expect(finished).toMatchObject({ status: 'finished', companyCount: 12 });
  expect(credits).toMatchObject({ spentMicros: 600_000, reservedMicros: 0 });
});

test('stops at the last company when more were asked for than there are', async () => {
  const limit = clayCompanies.length + 7;

  const { build: finished, credits } = await build(
    searchFor(clay, rule('job_title', 'Lighthouse keeper of the moon')),
    { companyLimit: limit, peopleCount: 5 },
  );

  expect(finished).toMatchObject({ status: 'finished', companyCount: clayCompanies.length });
  expect(credits).toMatchObject({
    spentMicros: clayCompanies.length * 50_000,
    reservedMicros: 0,
  });
});

test('does not pay twice for a page of companies whose answer was lost', async () => {
  const { build: finished, pages } = await build(
    searchFor(clay),
    { companyLimit: 10, peopleCount: 10_000 },
    ({ script }) => {
      script(companiesId, [{ kind: 'answer_then_drop' }]);
    },
  );

  expect(finished).toMatchObject({ status: 'finished', companyCount: 10 });
  expect(pages.reduce((total, { costMicros }) => total + costMicros, 0)).toBe(270_000);
});
