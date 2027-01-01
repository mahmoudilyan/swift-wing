import { foundToolSchema, readDomain } from '@swift-wing/shared';
import type { FoundTool } from '@swift-wing/shared';
import { z } from 'zod';
import type { ToolCompanyPage, ToolCompanyQuery } from '../tool-query.ts';
import type { AnswerReading, CallReader } from './outcomes.ts';

export const toolNamesId = 'theirstack.catalog.keywords';
export const toolCompaniesId = 'theirstack.companies.search';

export const shownTools = 20;

const toolSchema = z
  .object({ name: z.string().min(1), slug: z.string().min(1), companies: z.number().nullish() })
  .transform(({ companies, name, slug }) => ({ name, slug, companyCount: companies ?? 0 }))
  .pipe(foundToolSchema);
const namesSchema = z.object({ data: z.array(z.unknown()) });
const companiesSchema = z.object({
  data: z.array(z.object({ domain: z.string().nullish().catch(null) })),
  metadata: z.object({ total_results: z.number().int().min(0) }),
});

export const toolNamesReader: CallReader<FoundTool[]> = {
  isFree: true,
  missStatuses: [],
  throttleStatuses: [429],
  read: (body) => {
    const { data } = namesSchema.safeParse(body);
    return data === undefined
      ? { kind: 'unreadable' }
      : {
          kind: 'found',
          value: data.data.flatMap((item) => toolSchema.safeParse(item).data ?? []),
        };
  },
};

export function describeToolCompanies(
  { countryCodes, domains, employees, slugs }: ToolCompanyQuery,
  { limit, page }: { limit: number; page: number },
) {
  if (slugs.length === 0) {
    throw new Error('A search for companies by their tools needs at least one tool.');
  }
  return {
    company_technology_slug_or: [...slugs],
    ...(countryCodes.length === 0 ? {} : { company_country_code_or: countryCodes }),
    ...(domains.length === 0 ? {} : { company_domain_or: domains }),
    ...(employees.min === undefined ? {} : { min_employee_count: employees.min }),
    ...(employees.max === undefined ? {} : { max_employee_count: employees.max }),
    include_total_results: true,
    limit,
    page,
  };
}

type Place = { limit: number; page: number };

function readPage(body: unknown, { limit, page }: Place): AnswerReading<ToolCompanyPage> {
  const { data: answer } = companiesSchema.safeParse(body);
  if (answer === undefined) {
    return { kind: 'unreadable' };
  }
  const { data, metadata } = answer;
  const domains = data.flatMap(({ domain }) => readDomain(domain ?? '') ?? []);
  const isLast = data.length < limit || (page + 1) * limit >= metadata.total_results;
  return {
    kind: 'found',
    value: { domains: [...new Set(domains)], total: metadata.total_results, isLast },
  };
}

export function createToolCompanyReader(place: Place): CallReader<ToolCompanyPage> {
  return {
    isFree: false,
    missStatuses: [],
    throttleStatuses: [429],
    read: (body) => readPage(body, place),
  };
}
