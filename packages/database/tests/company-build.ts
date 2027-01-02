import { randomUUID } from 'node:crypto';
import type { SourceCompany } from '@swift-wing/enrichment';
import type { CheckedCompany } from '@swift-wing/shared';
import type { Database } from '../src/create-database.ts';
import {
  findNextSource,
  readListBuild,
  saveCheckedCompanies,
  saveFoundCompanies,
  startListBuild,
} from '../src/index.ts';
import type { CompanyBuild, CompanyResult, FoundCompanies } from '../src/index.ts';

export function describeCompany(
  number: number,
  change: Partial<CheckedCompany> = {},
): CheckedCompany {
  const text = String(number);
  return {
    domain: `shop-${text}.example`,
    name: `متجر ${text}`,
    countryCode: 'SA',
    email: `sales@shop-${text}.example`,
    phone: '+966500000101',
    technologies: ['Salla', 'Tabby'],
    checkedOn: '2026-12-15',
    whatsapp: '+966500000102',
    instagram: null,
    origins: { country: 'store_catalog', email: 'store_website', phone: 'store_website' },
    ...change,
  };
}

export function describeCompanies(first: number, last: number) {
  return Array.from({ length: last - first + 1 }, (_, index) => describeCompany(first + index));
}

export function describeCompanyBuild(
  request: Partial<CompanyBuild> & { workspaceId: string },
): CompanyBuild {
  return {
    requestId: randomUUID(),
    destination: { name: 'Stores' },
    query: {
      technologies: ['salla'],
      without: [],
      match: 'any',
      countries: ['SA'],
      includeUnknownCountry: true,
      seenWithinDays: 180,
      contact: 'any',
      needsProducts: false,
    },
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    companyCount: 100,
    at: new Date('2026-12-15T12:00:00Z'),
    ...request,
  };
}

export async function startCompanyBuild(
  database: Database,
  request: Parameters<typeof describeCompanyBuild>[0],
) {
  const result = await startListBuild(database, describeCompanyBuild(request));
  if (result.status !== 'started') {
    throw new Error(`The build did not start: ${result.status}`);
  }
  return result;
}

export function describeSource(domain: string): SourceCompany {
  return { domain, title: domain, country: null, emails: [], phones: [], links: [] };
}

export function describeUsable(companies: readonly CheckedCompany[]): CompanyResult[] {
  return companies.map((company) => ({
    ...{ kind: 'usable' as const, company },
    ...{ domain: company.domain, network: 'salla' },
  }));
}

export async function saveFound(
  database: Database,
  buildId: string,
  domains: readonly string[],
  change: Partial<FoundCompanies> = {},
) {
  const build = await readListBuild(database, buildId);
  if (build === undefined) {
    throw new Error('The build does not exist');
  }
  const next = findNextSource(build.sources) ?? { branch: 0, page: 0 };
  return saveFoundCompanies(database, {
    ...{ buildId, branch: next.branch, page: next.page },
    companies: domains.map(describeSource),
    ...{ outsideCount: 0, knownCount: 0 },
    ...{ cursor: 'next', costMicros: 132_000, isLast: false },
    ...change,
  });
}

export async function saveCompanies(
  database: Database,
  buildId: string,
  companies: readonly CheckedCompany[],
  change: Partial<FoundCompanies> = {},
) {
  const domains = companies.map(({ domain }) => domain);
  const status = await saveFound(database, buildId, domains, change);
  return status === 'running'
    ? saveCheckedCompanies(database, {
        ...{ buildId, at: new Date(), left: [], waiting: null },
        results: describeUsable(companies),
      })
    : status;
}
