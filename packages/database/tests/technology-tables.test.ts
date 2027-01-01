import { randomUUID } from 'node:crypto';
import type { CompanyQuery } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  companyPreviews,
  companySearches,
  siteChecks,
  technologyChanges,
  technologyFacts,
} from '../src/schema/index.ts';
import { expectRefusal } from './expect-refusal.ts';
import { createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const query: CompanyQuery = {
  technologies: ['salla'],
  without: [],
  match: 'any',
  countries: ['SA'],
  includeUnknownCountry: true,
  seenWithinDays: 180,
  contact: 'any',
  needsProducts: false,
};

async function createCheck() {
  const domain = `${randomUUID()}.example`;
  await database.insert(siteChecks).values({ domain });
  return domain;
}

test('workspaces share one preview, asked for once', async () => {
  const queryHash = randomUUID();
  const asked = await Promise.all(
    Array.from({ length: 10 }, () =>
      database
        .insert(companyPreviews)
        .values({ queryHash, query })
        .onConflictDoNothing()
        .returning({ queryHash: companyPreviews.queryHash }),
    ),
  );
  expect(asked.flat()).toHaveLength(1);

  const search = { workspaceId: await createWorkspace(database), queryHash };
  await database.insert(companySearches).values({ ...search, isPaid: true, costMicros: 24_000 });
  await expectRefusal(
    database.insert(companySearches).values({ ...search, isPaid: false, costMicros: 1 }),
    'company_searches_cost',
  );
  await database.delete(companyPreviews).where(eq(companyPreviews.queryHash, queryHash));
  expect(await database.$count(companySearches, eq(companySearches.queryHash, queryHash))).toBe(0);
});

test('a preview is done only with all of its numbers', async () => {
  const done = {
    query,
    status: 'done' as const,
    matchCount: 2345,
    unknownCountryCount: 6700,
    isExact: true,
    sample: [],
    finishedAt: new Date(),
  };
  const add = (change: Partial<typeof companyPreviews.$inferInsert>) =>
    database.insert(companyPreviews).values({ ...done, queryHash: randomUUID(), ...change });

  await expect(add({})).resolves.toBeDefined();
  await expectRefusal(add({ unknownCountryCount: null }), 'company_previews_done');
  await expectRefusal(add({ sample: null }), 'company_previews_done');
  await expectRefusal(add({ matchCount: -1 }), 'company_previews_count');
});

test('a checked website has a state, and a success has a baseline', async () => {
  const add = (change: Partial<typeof siteChecks.$inferInsert>) =>
    database.insert(siteChecks).values({ domain: randomUUID(), ...change });
  const at = new Date();

  await expect(add({ state: 'blocked', checkedAt: at })).resolves.toBeDefined();
  await expectRefusal(add({ checkedAt: at }), 'site_checks_state');
  await expectRefusal(add({ succeededAt: at }), 'site_checks_success');
  await expectRefusal(add({ domain: '' }), 'site_checks_domain');
});

test('knows one fact for each technology of a website', async () => {
  const domain = await createCheck();
  const at = new Date();
  const fact = { domain, technology: 'salla', isUsed: true, firstSeenAt: at, lastSeenAt: at };

  await database.insert(technologyFacts).values(fact);
  await expectRefusal(
    database.insert(technologyFacts).values(fact),
    'technology_facts_domain_technology_pk',
  );
  await expectRefusal(
    database.insert(technologyFacts).values({ ...fact, technology: 'zid', isUsed: false }),
    'technology_facts_missing',
  );
});

test('records a change of technology once, and again when it comes back', async () => {
  const domain = await createCheck();
  const change = { domain, technology: 'zid', change: 'started' as const, episode: 1 };
  const add = (episode: number) =>
    database
      .insert(technologyChanges)
      .values({ ...change, episode, round: randomUUID() })
      .onConflictDoNothing()
      .returning({ id: technologyChanges.id });

  const recorded = await Promise.all(Array.from({ length: 10 }, () => add(1)));
  expect(recorded.flat()).toHaveLength(1);
  expect(await add(2)).toHaveLength(1);
  await database.delete(siteChecks).where(eq(siteChecks.domain, domain));
  expect(await database.$count(technologyChanges, eq(technologyChanges.domain, domain))).toBe(0);
});
