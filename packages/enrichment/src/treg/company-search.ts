import { countries } from '@swift-wing/shared';
import { z } from 'zod';
import type { CompanyFilters } from '../company-query.ts';
import { cleanText } from './clean-text.ts';
import type { AnswerReading, CallReader } from './outcomes.ts';

export type SourceCompany = {
  domain: string;
  title: string;
  country: string | null;
  emails: string[];
  phones: string[];
  links: string[];
};
export type CompanyPage = {
  companies: SourceCompany[];
  total: number;
  cursor: string | null;
  isLast: boolean;
};

export const companySearchId =
  'dataforseo.domain-analytics-technologies-domains-by-html-terms-live';

const goodStatus = 20_000;
const nothingFoundStatus = 40_102;
const mostTexts = 20;
const countryCodes = new Set(countries.map(({ code }) => code));

const text = z.string().nullish().catch(null);
const texts = z.array(z.unknown()).nullish().catch(null);
const domainSchema = z.object({
  domain: z.string(),
  title: text,
  country_iso_code: text,
  phone_numbers: texts,
  emails: texts,
  social_graph_urls: texts,
});
const resultSchema = z.object({
  total_count: z.number().int().min(0),
  offset_token: z.string().min(1).nullish(),
  items: z.array(z.unknown()).nullish(),
});
const answerSchema = z.object({
  tasks: z
    .array(
      z.object({ status_code: z.number(), result: z.array(resultSchema.nullable()).nullish() }),
    )
    .min(1),
});

function readTexts(values: readonly unknown[] | null | undefined) {
  return (values ?? [])
    .filter((value) => typeof value === 'string')
    .map(cleanText)
    .filter((value) => value !== '')
    .slice(0, mostTexts);
}

function readCompany(item: unknown): SourceCompany[] {
  const { data } = domainSchema.safeParse(item);
  const domain = cleanText(data?.domain).toLowerCase();
  if (data === undefined || domain === '') {
    return [];
  }
  const country = cleanText(data.country_iso_code).toUpperCase();
  return [
    {
      domain,
      title: cleanText(data.title),
      country: countryCodes.has(country) ? country : null,
      emails: readTexts(data.emails),
      phones: readTexts(data.phone_numbers),
      links: readTexts(data.social_graph_urls),
    },
  ];
}

type Result = z.output<typeof resultSchema>;
const nothing: CompanyPage = { companies: [], total: 0, cursor: null, isLast: true };

function readResult({ items, offset_token, total_count }: Result, seenBefore: number): CompanyPage {
  const found = items ?? [];
  const cursor = offset_token ?? null;
  const isLast = [cursor === null, found.length === 0, seenBefore + found.length >= total_count];
  return {
    companies: found.flatMap(readCompany),
    total: total_count,
    cursor,
    isLast: isLast.includes(true),
  };
}

function readTask(body: unknown) {
  const task = answerSchema.safeParse(body).data?.tasks[0];
  const code = task?.status_code ?? 0;
  return { code, result: code === goodStatus ? task?.result?.[0] : null };
}

function readPage(body: unknown, seenBefore: number): AnswerReading<CompanyPage> {
  const { code, result } = readTask(body);
  if (code === nothingFoundStatus) {
    return { kind: 'found', value: nothing };
  }
  if (code >= 40_000 && code < 50_000) {
    return { kind: 'rejected' };
  }
  return result ? { kind: 'found', value: readResult(result, seenBefore) } : { kind: 'unreadable' };
}

export function createCompanyReader(seenBefore: number): CallReader<CompanyPage> {
  return {
    isFree: false,
    missStatuses: [],
    throttleStatuses: [429],
    read: (body) => readPage(body, seenBefore),
  };
}

export function describeCompanyTask(
  { terms, mode, conditions }: CompanyFilters,
  { limit, cursor }: { limit: number; cursor: string | null },
) {
  if (terms.length === 0) {
    throw new Error('A company search needs at least one technology.');
  }
  return {
    search_terms: terms,
    mode,
    filters: conditions.flatMap((condition, index) =>
      index === 0 ? [condition] : ['and', condition],
    ),
    order_by: ['domain_rank,desc'],
    limit,
    ...(cursor === null ? {} : { offset_token: cursor }),
  };
}
