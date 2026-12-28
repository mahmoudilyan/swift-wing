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
import type { CheckSite, CompanyQuery, FoundCompany } from '@swift-wing/shared';
import { createLimit } from '../create-limit.ts';
import { readSearchOutcome } from '../read-search-outcome.ts';
import { createUnread } from './check-companies.ts';
import { canBeCompany, judgeCompany } from './judge-company.ts';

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
  async function checkExample(
    { source, branch }: Example,
    query: CompanyQuery,
  ): Promise<FoundCompany[]> {
    const check = await checkSite(source.domain).catch(() => createUnread(now()));
    const verdict = judgeCompany(source, check, {
      query: { ...query, without: [], contact: 'any' },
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
      },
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
      const limit = createLimit(checksAtOnce);
      const examples = removeRepeated(takeTurns(paidPages.map((page) => page.examples))).slice(
        0,
        mostExamples,
      );
      const checked = await Promise.all(
        examples.map((example) => limit(() => checkExample(example, query))),
      );
      await saveCompanyCount(database, {
        ...reference,
        searchId,
        matchCount,
        unknownCountryCount: Math.max(0, sum(allPages, 'total') - matchCount),
        isExact: isExactCount(branches),
        companies: checked.flat(),
        costMicros: sum(paidPages, 'costMicros'),
      });
    },
    failCompanySearch: (reference: PreviewReference) => failCompanyPreview(database, reference),
  };
}

export type CompanySearchActivities = ReturnType<typeof createCompanySearchActivities>;
