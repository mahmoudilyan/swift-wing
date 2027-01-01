import type { CompanyQuery } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  failCompanyPreview,
  findOpenPreview,
  purgeCompanySearches,
  readCompanyPreview,
  saveCompanyCount,
  saveCompanySearch,
  sumSearchCosts,
} from '../src/index.ts';
import { companyPreviews, companySearches } from '../src/schema/index.ts';
import { saveCompanies, startCompanyBuild } from './company-build.ts';
import { createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const hourMs = 60 * 60 * 1000;
const company = {
  domain: 'shop.example',
  name: 'متجر',
  country: 'SA',
  isCountryKnown: true,
  technologies: ['salla'],
  hasEmail: true,
  hasPhone: false,
  hasFewProducts: false,
};
const counts = { matchCount: 2345, unknownCountryCount: 6700, isExact: true };

function describeQuery(change: Partial<CompanyQuery> = {}): CompanyQuery {
  return {
    technologies: ['salla'],
    without: [],
    match: 'any',
    countries: ['SA'],
    includeUnknownCountry: true,
    seenWithinDays: 180,
    contact: 'any',
    needsProducts: false,
    ...change,
  };
}

async function save(workspaceId: string, query: CompanyQuery) {
  const saved = await saveCompanySearch(database, { workspaceId, query });
  if (saved.status !== 'saved') {
    throw new Error(saved.status);
  }
  return saved;
}

async function finish(saved: Awaited<ReturnType<typeof save>>, costMicros = 48_000) {
  const open = await findOpenPreview(database, saved);
  return saveCompanyCount(database, {
    ...saved,
    ...counts,
    searchId: open?.searchId ?? '',
    companies: [company],
    costMicros,
  });
}

test('asks the source once for all workspaces', async () => {
  const [first, second] = await Promise.all([createWorkspace(database), createWorkspace(database)]);
  const query = describeQuery();
  const [mine, theirs] = await Promise.all([save(first, query), save(second, query)]);

  expect(mine.queryHash).toBe(theirs.queryHash);
  expect(mine.searchId).not.toBe(theirs.searchId);
  expect(await finish(mine)).toBe(true);
  expect(await finish(mine)).toBe(false);

  for (const { searchId, workspaceId } of [
    { searchId: mine.searchId, workspaceId: first },
    { searchId: theirs.searchId, workspaceId: second },
  ]) {
    expect(await readCompanyPreview(database, { workspaceId, searchId })).toEqual({
      ...counts,
      status: 'done',
      id: searchId,
      companies: [company],
    });
  }
  expect(
    await readCompanyPreview(database, { workspaceId: second, searchId: mine.searchId }),
  ).toBeUndefined();
  const paid = await database
    .select({ isPaid: companySearches.isPaid, costMicros: companySearches.costMicros })
    .from(companySearches)
    .where(eq(companySearches.queryHash, mine.queryHash));
  expect(paid.toSorted((left, right) => left.costMicros - right.costMicros)).toEqual([
    { isPaid: false, costMicros: 0 },
    { isPaid: true, costMicros: 48_000 },
  ]);
  const again = await save(
    first,
    describeQuery({ contact: 'email', includeUnknownCountry: false }),
  );
  expect(again).toEqual(mine);
});

test('asks again after a day, after a failure and after silence', async () => {
  const workspaceId = await createWorkspace(database);
  const query = describeQuery({ countries: ['AE'] });
  const first = await save(workspaceId, query);
  await failCompanyPreview(database, first);
  expect(await readCompanyPreview(database, { workspaceId, ...first })).toEqual({
    status: 'failed',
    id: first.searchId,
  });

  const second = await save(workspaceId, query);
  expect(second).toMatchObject({ queryHash: first.queryHash, attempt: 2 });
  expect(await finish(first)).toBe(false);
  const age = (ms: number) =>
    database
      .update(companyPreviews)
      .set({ startedAt: new Date(Date.now() - ms) })
      .where(eq(companyPreviews.queryHash, first.queryHash));
  await age(100_000);
  expect(await readCompanyPreview(database, { workspaceId, ...second })).toMatchObject({
    status: 'failed',
  });

  const third = await save(workspaceId, query);
  await finish(third);
  await age(23 * hourMs);
  expect(await save(workspaceId, query)).toEqual(third);
  await age(25 * hourMs);
  expect(await save(workspaceId, query)).toMatchObject({ attempt: 4 });
});

test('allows sixty new previews a day, and known ones after that', async () => {
  const workspaceId = await createWorkspace(database);
  const known = describeQuery({ countries: ['KW'] });
  const saved = await save(workspaceId, known);
  await finish(saved);
  await database.insert(companySearches).values(
    Array.from({ length: 59 }, () => ({
      workspaceId,
      queryHash: saved.queryHash,
      isPaid: true,
    })),
  );

  expect(
    await saveCompanySearch(database, { workspaceId, query: describeQuery({ countries: ['QA'] }) }),
  ).toEqual({ status: 'too_many' });
  expect(await saveCompanySearch(database, { workspaceId, query: known })).toMatchObject({
    status: 'saved',
  });
  const other = await createWorkspace(database);
  expect(await save(other, describeQuery({ countries: ['QA'] }))).toMatchObject({ attempt: 1 });
});

test('adds up what previews and builds cost, and forgets old previews', async () => {
  const workspaceId = await createWorkspace(database);
  const saved = await save(workspaceId, describeQuery({ countries: ['OM'] }));
  await finish(saved, 26_400);
  const { buildId } = await startCompanyBuild(database, { workspaceId });
  await saveCompanies(database, buildId, []);
  await saveCompanies(database, buildId, []);
  const day = { from: new Date(Date.now() - hourMs), to: new Date(Date.now() + hourMs) };

  expect(await sumSearchCosts(database, day)).toContainEqual({ workspaceId, micros: 290_400 });
  expect(await sumSearchCosts(database, { from: day.to, to: day.to })).toEqual([]);

  await purgeCompanySearches(database, { before: day.to });
  expect(await database.$count(companyPreviews)).toBe(0);
  expect(await database.$count(companySearches)).toBe(0);
});
