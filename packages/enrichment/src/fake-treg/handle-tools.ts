import { countries } from '@swift-wing/shared';
import { z } from 'zod';
import { readToolPagePrice } from '../tool-query.ts';
import { toolNamesId } from '../treg/tool-companies.ts';
import type { ProviderAnswer } from './answers.ts';
import { sampleCompanies } from './directory.ts';
import type { Parameters, ToolSourceId } from './endpoints.ts';

const clayShare = 9;
const countryCodes = new Map(countries.map(({ code, name }) => [name, code]));
const namesSchema = z.strictObject({
  q: z.string(),
  limit: z.coerce.number().int().min(1),
  keyword_type: z.literal('technology'),
});
const size = z.number().int().min(1).optional();
const companiesSchema = z.strictObject({
  company_technology_slug_or: z.array(z.string()).min(1),
  company_country_code_or: z.array(z.string()).optional(),
  company_domain_or: z.array(z.string()).optional(),
  min_employee_count: size,
  max_employee_count: size,
  include_total_results: z.literal(true),
  limit: z.number().int().min(1).max(100),
  page: z.number().int().min(0),
});

function toSlug(name: string) {
  return name.toLowerCase().replaceAll(' ', '-');
}

const companies = sampleCompanies.map((company, index) => ({
  ...company,
  countryCode: countryCodes.get(company.country) ?? '',
  tools: [...company.technologies, ...(index % clayShare === 0 ? ['Clay'] : [])],
}));

const tools = [...new Set(companies.flatMap((company) => company.tools))]
  .map((name) => ({
    name,
    slug: toSlug(name),
    companies: companies.filter((company) => company.tools.includes(name)).length,
  }))
  .toSorted((left, right) => right.companies - left.companies);

function answerNames(parameters: Parameters) {
  const { data } = namesSchema.safeParse(parameters);
  if (data === undefined) {
    return null;
  }
  const wanted = data.q.toLowerCase();
  const found = tools.filter(({ name }) => name.toLowerCase().includes(wanted));
  const body = { data: found.slice(0, data.limit), metadata: { total_results: found.length } };
  return { status: 200, body, costMicros: 0, isMiss: false };
}

type Question = z.output<typeof companiesSchema>;

function fits(company: (typeof companies)[number], question: Question) {
  const { company_country_code_or: codes, company_domain_or: domains } = question;
  const { max_employee_count: largest, min_employee_count: smallest } = question;
  return [
    company.tools.some((name) => question.company_technology_slug_or.includes(toSlug(name))),
    codes?.includes(company.countryCode) !== false,
    domains?.includes(company.domain) !== false,
    company.size >= (smallest ?? 0) && company.size <= (largest ?? Infinity),
  ].every(Boolean);
}

function answerCompanies(parameters: Parameters): ProviderAnswer | null {
  const { data: question } = companiesSchema.safeParse(parameters);
  if (question === undefined) {
    return null;
  }
  const { limit, page } = question;
  const found = companies.filter((company) => fits(company, question));
  const shown = found.slice(page * limit, (page + 1) * limit);
  const body = {
    data: shown.map(({ domain, name }) => ({ domain, name })),
    metadata: { total_results: found.length },
  };
  return { status: 200, body, costMicros: readToolPagePrice(shown.length), isMiss: false };
}

export function answerTools(endpointId: ToolSourceId, parameters: Parameters) {
  return endpointId === toolNamesId ? answerNames(parameters) : answerCompanies(parameters);
}

export function readToolSearchPrice(parameters: Parameters) {
  return readToolPagePrice(Number(parameters['limit']));
}
