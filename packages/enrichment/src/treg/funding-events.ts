import {
  chooseCompanyNames,
  foldText,
  mostInvestors,
  nameRound,
  readDomain,
} from '@swift-wing/shared';
import type { FundingEvent } from '@swift-wing/shared';
import { z } from 'zod';
import { cleanText } from './clean-text.ts';
import type { CallReader } from './outcomes.ts';

export const fundingEventsId = 'predictleads.companies.financing_events';

const mostEvents = 1000;
const webAddress = z.url({ protocol: /^https?$/ });
const reference = z.object({ id: z.string() });
const eventSchema = z.object({
  id: z.string().min(1),
  attributes: z.object({
    effective_date: z.iso.date().nullable().catch(null),
    found_at: z.coerce.date().min(new Date(1)),
    categories: z.array(z.string()).catch([]),
    financing_type_normalized: z.string().nullable().catch(null),
    amount_normalized: z.number().int().positive().nullable().catch(null),
    source_urls: z.array(z.unknown()).catch([]),
  }),
  relationships: z.object({
    company: z.object({ data: reference }),
    investors: z.object({ data: z.array(reference) }).catch({ data: [] }),
  }),
});
const companySchema = z.object({
  id: z.string(),
  attributes: z.object({ domain: z.string().nullish(), company_name: z.string().nullish() }),
});
const pageSchema = z.object({
  data: z.array(z.unknown()),
  included: z.array(z.unknown()).nullish(),
});

type Company = z.output<typeof companySchema>['attributes'];

function readCompanies(included: readonly unknown[]): ReadonlyMap<string, Company> {
  return new Map(
    included.flatMap((item) => {
      const { data } = companySchema.safeParse(item);
      return data === undefined ? [] : [[data.id, data.attributes] as const];
    }),
  );
}

function findArticle(addresses: readonly unknown[], names: readonly string[]) {
  const links = addresses.flatMap((address) => webAddress.safeParse(address).data ?? []);
  const isAbout = (link: string) => {
    const words = ` ${foldText(new URL(link).pathname)} `;
    return names.some((name) => words.includes(` ${foldText(name)} `));
  };
  return links.find(isAbout) ?? null;
}

function readEvent(
  item: unknown,
  { companies, companyDomain }: { companies: ReadonlyMap<string, Company>; companyDomain: string },
): FundingEvent[] {
  const { data: event } = eventSchema.safeParse(item);
  if (event === undefined) {
    return [];
  }
  const { attributes, relationships } = event;
  const owner = companies.get(relationships.company.data.id);
  if (readDomain(owner?.domain ?? '') !== companyDomain) {
    return [];
  }
  const investors = relationships.investors.data
    .map(({ id }) => cleanText(companies.get(id)?.company_name))
    .filter((name) => name !== '');
  const names = chooseCompanyNames(companyDomain, [owner?.company_name ?? '']);
  return [
    {
      id: event.id,
      round: nameRound(attributes.financing_type_normalized, attributes.categories),
      amount: attributes.amount_normalized,
      happenedOn: attributes.effective_date,
      foundAt: attributes.found_at,
      investors: [...new Set(investors)].slice(0, mostInvestors),
      link: findArticle(attributes.source_urls, names),
    },
  ];
}

export function createEventsReader(companyDomain: string): CallReader<FundingEvent[]> {
  return {
    isFree: false,
    missStatuses: [404],
    throttleStatuses: [429],
    read: (body) => {
      const { data: page } = pageSchema.safeParse(body);
      if (page === undefined) {
        return { kind: 'unreadable' };
      }
      const companies = readCompanies(page.included ?? []);
      const value = page.data.flatMap((item) => readEvent(item, { companies, companyDomain }));
      return { kind: 'found', value };
    },
  };
}

export function describeEventsQuery(companyDomain: string) {
  if (companyDomain === '' || readDomain(companyDomain) !== companyDomain) {
    throw new Error('A question about rounds needs a website address.');
  }
  return { company_id_or_domain: companyDomain, limit: mostEvents };
}
