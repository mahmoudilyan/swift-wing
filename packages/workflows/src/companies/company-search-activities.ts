import { setTimeout as sleep } from 'node:timers/promises';
import { failCompanyPreview, findOpenPreview, saveCompanyCount } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import {
  companyExampleCount,
  describeCompanyFilters,
  isExactCount,
  listCompanyBranches,
} from '@swift-wing/enrichment';
import type { CompanyBranch, CountryScope, SourceCompany } from '@swift-wing/enrichment';
import type { TregClient } from '@swift-wing/enrichment/treg';
import { companyKeys } from '@swift-wing/shared';
import type { CheckSite, CompanyQuery, FoundCompany, SiteCheck } from '@swift-wing/shared';
import { readSearchOutcome } from '../read-search-outcome.ts';
import { checkInPace } from '../websites/check-in-pace.ts';
import { createUnread } from './check-companies.ts';
import { canBeCompany, hasFewProducts, judgeCompany } from './judge-company.ts';

export type PreviewReference = { queryHash: string; attempt: number };
type SearchContext = {
  checkSite: CheckSite;
  database: Database;
  now: () => Date;
  treg: TregClient;
};
type Example = { source: SourceCompany; branch: CompanyBranch };

const longestDelayMs = 60_000;
const checksAtOnce = 20;
const checkingMs = 8000;
const mostExamples = 40;

function removeRepeated(examples: readonly Example[]) {
  const byKey = new Map<string, Example>();
  for (const example of examples) {
    const key = companyKeys({ company_domain: example.source.domain })[0]?.key;
    if (key !== undefined && !byKey.has(key) && canBeCompany(example.source)) {
      byKey.set(key, example);
    }
  }
  return [...byKey.values()];
}

function takeTurns<Item>(lists: readonly (readonly Item[])[]) {
  const longest = Math.max(0, ...lists.map(({ length }) => length));
  return Array.from({ length: longest }, (_, index) =>
    lists.flatMap((list) => list.slice(index, index + 1)),
  ).flat();
}

export function createCompanySearchActivities({ checkSite, database, now, treg }: SearchContext) {
  function describeExample(
    { source, branch }: Example,
    query: CompanyQuery,
    check: SiteCheck,
  ): FoundCompany[] {
    const verdict = judgeCompany(source, check, {
      query: { ...query, without: [], contact: 'any', needsProducts: false },
      searched: branch.technologies,
    });
    if (verdict.kind !== 'usable') {
      return [];
    }
    const { domain, name, countryCode, email, phone } = verdict.company;
    return [
      {
        domain,
        name,
        country: countryCode,
        isCountryKnown: source.country !== null,
        technologies: [...new Set([...branch.technologies, ...check.technologies])],
        hasEmail: email !== null,
        hasPhone: phone !== null,
        hasFewProducts: hasFewProducts(check, branch.technologies),
      },
    ];
  }

  async function checkExamples(examples: readonly Example[], query: CompanyQuery) {
    const checked = new Map<string, FoundCompany[]>();
    const ending = new AbortController();
    const end = sleep(checkingMs, undefined, { signal: ending.signal }).catch(() => undefined);
    const safeCheck: CheckSite = (domain) =>
      Promise.race([
        checkSite(domain).catch(() => createUnread(now())),
        end.then(() => createUnread(now())),
      ]);
    const left = await checkInPace(
      examples.map((example) => ({ example, domain: example.source.domain, network: null })),
      {
        ...{ atOnce: checksAtOnce, checkSite: safeCheck, endsAt: Date.now() + checkingMs },
        onAnswer: ({ domain, example }, check) => {
          checked.set(domain, describeExample(example, query, check));
        },
      },
    );
    ending.abort();
    const unread = createUnread(now());
    return [
      ...examples.flatMap(({ source }) => checked.get(source.domain) ?? []),
      ...left.flatMap(({ website }) => describeExample(website.example, query, unread)),
    ];
  }

  return {
    async countCompanies(reference: PreviewReference): Promise<void> {
      const open = await findOpenPreview(database, reference);
      if (open === undefined) {
        return;
      }
      const { query, startedAt, workspaceId, searchId } = open;
      const branches = listCompanyBranches(query);

      async function ask(branch: CompanyBranch, index: number, scope: CountryScope) {
        const { queryHash, attempt } = reference;
        const outcome = await treg.searchCompanies({
          workspaceId,
          filters: describeCompanyFilters(query, branch, { scope, at: startedAt }),
          cursor: null,
          seenBefore: 0,
          limit: companyExampleCount,
          purpose: 'preview',
          idempotencyKey: `preview-${queryHash.slice(0, 32)}-${String(attempt)}-${String(index)}-${scope}`,
        });
        const { companies, total } = readSearchOutcome(outcome, { now: now(), longestDelayMs });
        return {
          total,
          examples: companies.map((source) => ({ source, branch })),
          costMicros: 'charge' in outcome ? outcome.charge.micros : 0,
        };
      }

      const known = Promise.all(branches.map((branch, index) => ask(branch, index, 'known')));
      const all =
        query.countries.length === 0
          ? known
          : Promise.all(branches.map((branch, index) => ask(branch, index, 'with_unknown')));
      const [knownPages, allPages] = await Promise.all([known, all]);
      const paidPages = allPages === knownPages ? knownPages : [...knownPages, ...allPages];
      const sum = (pages: typeof knownPages, key: 'costMicros' | 'total') =>
        pages.reduce((total, page) => total + page[key], 0);
      const matchCount = sum(knownPages, 'total');
      const examples = removeRepeated(takeTurns(paidPages.map((page) => page.examples))).slice(
        0,
        mostExamples,
      );
      const companies = await checkExamples(examples, query);
      await saveCompanyCount(database, {
        ...reference,
        searchId,
        matchCount,
        unknownCountryCount: Math.max(0, sum(allPages, 'total') - matchCount),
        isExact: isExactCount(branches),
        companies,
        costMicros: sum(paidPages, 'costMicros'),
      });
    },
    failCompanySearch: (reference: PreviewReference) => failCompanyPreview(database, reference),
  };
}

export type CompanySearchActivities = ReturnType<typeof createCompanySearchActivities>;
