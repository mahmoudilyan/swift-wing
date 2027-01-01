import { readCompanyPreview, saveCompanySearch } from '@swift-wing/database';
import { companySearchId, createTregClient } from '@swift-wing/enrichment/treg';
import {
  createFakeTreg,
  createSampleSiteCheck,
  sampleStores,
} from '@swift-wing/enrichment/fake-treg';
import type { FakeTreg } from '@swift-wing/enrichment/fake-treg';
import { gulfCountries } from '@swift-wing/shared';
import type { CheckSite, CompanyPreview, CompanyQuery } from '@swift-wing/shared';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  createListWorkers,
  createWorkspace,
  openDatabase,
  readHistory,
} from '../../tests/open-lists.ts';
import { companySearch } from '../workflows.ts';

const database = await openDatabase();
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

const gulfStores: CompanyQuery = {
  technologies: ['salla', 'zid'],
  without: [],
  match: 'any',
  countries: [...gulfCountries].toSorted(),
  includeUnknownCountry: true,
  seenWithinDays: 180,
  contact: 'any',
  needsProducts: false,
};

function openTreg() {
  const token = 'test-token';
  let time = Date.now();
  const now = () => new Date((time += 10));
  const treg = createFakeTreg({ token, now });
  const client = createTregClient({
    url: 'https://treg.example',
    token,
    now,
    fetch: treg.handle,
    log: () => undefined,
  });
  return {
    treg,
    dataSource: { mode: 'sample' as const, treg: client, tokenFingerprint: 'test' },
  };
}

async function run(
  change: Partial<CompanyQuery>,
  {
    checkSite = createSampleSiteCheck(() => new Date()),
    prepare,
  }: { checkSite?: CheckSite; prepare?: (treg: FakeTreg) => void } = {},
) {
  const { treg, dataSource } = openTreg();
  prepare?.(treg);
  const workspaceId = await createWorkspace(database);
  const saved = await saveCompanySearch(database, {
    workspaceId,
    query: { ...gulfStores, ...change },
  });
  if (saved.status !== 'saved') {
    throw new Error(saved.status);
  }
  const { searchId, queryHash, attempt } = saved;
  const workflowId = `company-search-${searchId}`;
  const { runUntil } = await createListWorkers(environment, {
    database,
    dataSource,
    checkSite,
  });
  await runUntil(() =>
    environment.client.workflow.execute(companySearch, {
      args: [queryHash, String(attempt)],
      taskQueue: 'people-search',
      workflowId,
    }),
  );
  const preview = await readCompanyPreview(database, { workspaceId, searchId });
  return { preview, treg, workflowId };
}

function readDone(preview: CompanyPreview | undefined) {
  if (preview?.status !== 'done') {
    throw new Error(preview?.status ?? 'missing');
  }
  return preview;
}

test('counts the stores with and without a country and shows checked examples', async () => {
  const { preview, treg, workflowId } = await run({});

  const { matchCount, unknownCountryCount, isExact, companies } = readDone(preview);
  expect(isExact).toBe(true);
  expect(matchCount).toBeGreaterThan(50);
  expect(unknownCountryCount).toBeGreaterThan(matchCount);
  expect(treg.calls.map(({ endpointId }) => endpointId)).toEqual(
    Array.from({ length: 4 }, () => companySearchId),
  );
  const states = new Map(sampleStores.map(({ domain, state }) => [domain, state]));
  expect(companies.map(({ domain }) => states.get(domain))).not.toContain('gone');
  expect(new Set(companies.map(({ domain }) => domain)).size).toBe(companies.length);
  expect(companies.filter(({ isCountryKnown }) => isCountryKnown).length).toBeGreaterThan(5);
  expect(companies.some(({ isCountryKnown }) => !isCountryKnown)).toBe(true);
  const history = await readHistory(environment, workflowId);
  for (const text of [companies[0]?.domain ?? 'nothing', 'salla', 'dataforseo']) {
    expect(history).not.toContain(text);
  }
});

test('asks once when every country counts', async () => {
  const { preview, treg } = await run({ technologies: ['shopify'], countries: [] });

  expect(readDone(preview).unknownCountryCount).toBe(0);
  expect(treg.calls).toHaveLength(1);
});

test('keeps the examples free of the choices that are not part of the count', async () => {
  const { preview } = await run({ technologies: ['zid'], contact: 'email' });

  expect(readDone(preview).companies.some(({ hasEmail }) => !hasEmail)).toBe(true);
});

test('marks the WooCommerce examples that sell next to nothing', async () => {
  const { preview } = await run({
    ...{ technologies: ['woocommerce'], countries: [], needsProducts: true },
  });

  const products = new Map(sampleStores.map((store) => [store.domain, store.productCount]));
  const { companies } = readDone(preview);
  expect(new Set(companies.map(({ hasFewProducts }) => hasFewProducts))).toEqual(
    new Set([true, false]),
  );
  for (const { domain, hasFewProducts } of companies) {
    if (!hasFewProducts) {
      expect(products.get(domain)).toBeGreaterThanOrEqual(5);
    }
  }
});

test('shows the examples without waiting for the slowest website', async () => {
  const slow = sampleStores.find(({ technologies }) => technologies.includes('shopify'));
  const read = createSampleSiteCheck(() => new Date());
  const startedAt = Date.now();
  const { preview } = await run(
    { technologies: ['shopify'], countries: [], seenWithinDays: 90 },
    {
      checkSite: (domain) =>
        domain === slow?.domain ? new Promise(() => undefined) : read(domain),
    },
  );

  expect(readDone(preview).companies.length).toBeGreaterThan(1);
  expect(Date.now() - startedAt).toBeLessThan(20_000);
});

test('says that the search failed when the source refuses it', async () => {
  const { preview } = await run(
    { technologies: ['salla'], seenWithinDays: 90 },
    {
      prepare: (treg) => {
        treg.script(
          companySearchId,
          Array.from({ length: 100 }, () => ({
            kind: 'refusal' as const,
            status: 429,
            code: 'provider_rate_limited',
            retryAfterSeconds: 5,
          })),
        );
      },
    },
  );

  expect(preview).toMatchObject({ status: 'failed' });
});
