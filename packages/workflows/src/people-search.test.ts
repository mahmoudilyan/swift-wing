import { failPeopleSearch, readPeopleSearch, savePeopleSearch } from '@swift-wing/database';
import type { RuleGroup, SearchPreview } from '@swift-wing/shared';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient } from '@swift-wing/enrichment/treg';
import type { FakeTreg } from '@swift-wing/enrichment/fake-treg';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  createListWorkers,
  createWorkspace,
  openDatabase,
  readHistory,
  searchFor,
} from '../tests/open-lists.ts';
import { peopleSearch } from './workflows.ts';

const database = await openDatabase();
const search = 'dropleads.people.search';
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

function openTreg() {
  const token = 'test-token';
  let time = Date.now();
  const now = () => new Date((time += 1000));
  const treg = createFakeTreg({ token, now });
  const client = createTregClient({
    url: 'https://treg.example',
    token,
    now,
    fetch: treg.handle,
    log: () => undefined,
  });
  const dataSource = { mode: 'sample' as const, treg: client, tokenFingerprint: 'test' };
  return { treg, dataSource };
}

async function run(rules: RuleGroup, { prepare }: { prepare?: (treg: FakeTreg) => void } = {}) {
  const { treg, dataSource } = openTreg();
  prepare?.(treg);
  const workspaceId = await createWorkspace(database);
  const saved = await savePeopleSearch(database, { workspaceId, rules });
  if (saved.status !== 'saved') {
    throw new Error(saved.status);
  }
  const { searchId } = saved;
  const workflowId = `people-search-${searchId}`;
  const { runUntil } = await createListWorkers(environment, {
    database,
    dataSource,
  });
  await runUntil(() =>
    environment.client.workflow.execute(peopleSearch, {
      args: [searchId],
      taskQueue: 'people-search',
      workflowId,
    }),
  );
  const request = { workspaceId, searchId, leaveOutKnown: false, leaveOutDoNotContact: false };
  const preview = await readPeopleSearch(database, request);
  return { preview, treg, workflowId };
}

function names(preview: SearchPreview | undefined) {
  return preview?.status === 'done' ? preview.people.map(({ name }) => name) : [];
}

const sales = {
  kind: 'rule' as const,
  id: 'title',
  field: 'job_title' as const,
  operator: 'any_of' as const,
  values: ['Head of Sales'],
};
const machinery = { ...sales, id: 'industry', field: 'industry' as const, values: ['machinery'] };
const nowhere = { ...sales, id: 'size', field: 'company_size' as const, values: [] };

test('saves the exact count and the first people, at no cost and without a trace of them', async () => {
  const { preview, treg, workflowId } = await run(searchFor(sales));

  expect(preview).toMatchObject({ status: 'done', matchCount: 80, isExact: true, advice: null });
  expect(names(preview)).toHaveLength(14);
  expect(treg.calls.map(({ endpointId, costMicros }) => [endpointId, costMicros])).toEqual([
    [search, 0],
  ]);
  const history = await readHistory(environment, workflowId);
  for (const text of [...names(preview), 'Head of Sales', 'linkedin.com', 'dropleads']) {
    expect(history).not.toContain(text);
  }
});

test('counts nobody twice who matches two alternatives', async () => {
  const either = { ...searchFor(sales, machinery), match: 'any' as const };
  const counts: number[] = [];
  for (const rules of [
    searchFor(sales),
    searchFor(machinery),
    searchFor(sales, machinery),
    either,
  ]) {
    const { preview } = await run(rules);
    expect(preview).toMatchObject({ isExact: true });
    counts.push(preview?.status === 'done' ? preview.matchCount : 0);
  }
  const [first = 0, second = 0, both = 0, total] = counts;

  expect(total).toBe(first + second - both);
  expect(both).toBeGreaterThan(0);
});

test('names the rule that leaves nobody', async () => {
  const size = { ...nowhere, operator: 'over' as const, from: 1_000_000 };

  const { preview } = await run(searchFor(sales, size));

  expect(preview).toMatchObject({
    status: 'done',
    matchCount: 0,
    people: [],
    advice: { kind: 'rule', id: 'size', countWithout: 80 },
  });
});

test('names a rule even when the search without another one cannot be asked', async () => {
  const rule = { ...sales, values: ['Germany'], field: 'country' as const };
  const country = { ...rule, id: 'country' };
  const size = { ...nowhere, operator: 'over' as const, from: 1_000_000 };
  const others = {
    kind: 'group' as const,
    id: 'others',
    match: 'any' as const,
    rules: [
      { ...rule, id: 'france', values: ['France'] },
      { ...machinery, id: 'machinery' },
      { ...sales, id: 'sales' },
      { ...rule, id: 'domain', field: 'company_domain' as const, values: ['acme.example'] },
    ],
  };

  const { preview } = await run(searchFor(country, size, others));

  expect(preview).toMatchObject({
    status: 'done',
    matchCount: 0,
    advice: { kind: 'rule', id: 'size' },
  });
});

test('waits as told by a busy source, and then answers', async () => {
  const refusal = {
    kind: 'refusal' as const,
    status: 429,
    code: 'provider_rate_limited',
    retryAfterSeconds: 5,
  };

  const { preview, treg } = await run(searchFor(sales), {
    prepare: ({ script }) => {
      script(search, [refusal, refusal]);
    },
  });

  expect(preview).toMatchObject({ status: 'done', matchCount: 80 });
  expect(treg.calls).toHaveLength(3);
});

test('fails after a minute without an answer', async () => {
  const refusal = {
    kind: 'refusal' as const,
    status: 429,
    code: 'provider_rate_limited',
    retryAfterSeconds: 25,
  };

  const { preview } = await run(searchFor(sales), {
    prepare: ({ script }) => {
      script(
        search,
        Array.from({ length: 50 }, () => refusal),
      );
    },
  });

  expect(preview).toMatchObject({ status: 'failed' });
});

test('answers without advice when only the advice fails', async () => {
  const size = { ...nowhere, operator: 'over' as const, from: 1_000_000 };
  const refusal = { kind: 'refusal' as const, status: 400, code: 'invalid_parameters' };

  const { preview } = await run(searchFor(sales, size), {
    prepare: ({ script }) => {
      script(
        `${search}.count`,
        Array.from({ length: 50 }, () => refusal),
      );
    },
  });

  expect(preview).toMatchObject({ status: 'done', matchCount: 0, advice: null });
});

test('does nothing for a search that is closed', async () => {
  const workspaceId = await createWorkspace(database);
  const saved = await savePeopleSearch(database, { workspaceId, rules: searchFor(sales) });
  const searchId = saved.status === 'saved' ? saved.searchId : '';
  await failPeopleSearch(database, searchId);
  const { treg, dataSource } = openTreg();
  const { runUntil } = await createListWorkers(environment, {
    database,
    dataSource,
  });

  await runUntil(() =>
    environment.client.workflow.execute(peopleSearch, {
      args: [searchId],
      taskQueue: 'people-search',
      workflowId: `closed-${searchId}`,
    }),
  );

  expect(treg.calls).toEqual([]);
});
