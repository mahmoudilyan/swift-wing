import { foldJobWords } from '@swift-wing/shared';
import { z } from 'zod';
import { mostJobCompanies, readJobPagePrice } from '../job-query.ts';
import { jobCountId, jobSearchId } from '../treg/job-posts.ts';
import type { ProviderAnswer } from './answers.ts';
import { readSampleTitle, sampleCompanies } from './directory.ts';
import type { Parameters, SignalSourceId } from './endpoints.ts';
import { readBytes } from './sample-person.ts';

const domains = z.array(z.string().min(1)).min(1).max(mostJobCompanies);
const phrases = z.array(z.string().regex(/^"[^"]+"$/));
const searchSchema = z.strictObject({
  company_domains: domains,
  ingested_after: z.iso.datetime(),
  ingested_before: z.iso.datetime(),
  sort_by: z.literal('first_ingested'),
  sort_order: z.literal('asc'),
  limit: z.number().int().min(1).max(100),
  job_titles: phrases.optional(),
  keywords: phrases.optional(),
  cursor: z.string().optional(),
});
type Search = z.output<typeof searchSchema>;
const countSchema = z.strictObject({ company_domains: domains, limit: z.literal(0) });

const dayMs = 24 * 60 * 60 * 1000;
const savedAfterMs = 6 * 60 * 60 * 1000;
const daysBetweenPosts = 5;
const mostDays = 60;
const companiesByDomain = new Map(sampleCompanies.map((company) => [company.domain, company]));

function buildJob(domain: string, day: number) {
  const company = companiesByDomain.get(domain);
  const seed = readBytes(domain).readUInt32BE(0);
  if (company === undefined || (seed + day) % daysBetweenPosts !== 0) {
    return [];
  }
  const savedAt = new Date(day * dayMs + savedAfterMs + (seed % 3600) * 1000);
  const title = readSampleTitle(seed + day);
  return [
    {
      _id: `sample-${domain}-${String(day)}`,
      job_title: title,
      application_link: `https://jobs.example/${domain}/${String(day)}`,
      location_raw: company.country,
      locations: [{ city: null, region: null, country: company.country }],
      date_posted: savedAt.toISOString().slice(0, 10),
      first_ingested: savedAt.toISOString().replace('Z', '000'),
      job_board: 'Sample board',
      company_name: company.name,
      company_link: domain,
      description: `<p>${company.name} is looking for a ${title}.</p>`,
    },
  ];
}

function listJobs({ company_domains, ingested_after, ingested_before }: Search) {
  const from = Date.parse(ingested_after);
  const to = Date.parse(ingested_before);
  const firstDay = Math.floor(from / dayMs);
  const days = Math.min(Math.floor(to / dayMs) - firstDay + 1, mostDays);
  return Array.from({ length: Math.max(days, 0) }, (_, index) => firstDay + index)
    .flatMap((day) => company_domains.flatMap((domain) => buildJob(domain, day)))
    .filter(({ first_ingested }) => {
      const savedAt = Date.parse(`${first_ingested}Z`);
      return savedAt >= from && savedAt < to;
    })
    .toSorted((left, right) => left.first_ingested.localeCompare(right.first_ingested));
}

function hasPhrase(source: string, asked: readonly string[] | undefined) {
  const words = ` ${foldJobWords(source)} `;
  return asked?.some((phrase) => words.includes(` ${foldJobWords(phrase)} `)) ?? true;
}

export function readJobSearchPrice({ limit }: Parameters) {
  return readJobPagePrice(typeof limit === 'number' ? limit : 100);
}

function answerJobSearch(parameters: Parameters): ProviderAnswer | null {
  const { data: search } = searchSchema.safeParse(parameters);
  if (search === undefined) {
    return null;
  }
  const { cursor, job_titles, keywords, limit } = search;
  const offset = Number(cursor ?? 0);
  const found = listJobs(search).filter(
    (job) => hasPhrase(job.job_title, job_titles) && hasPhrase(job.description, keywords),
  );
  const jobs = found.slice(offset, offset + limit);
  const next = offset + jobs.length;
  return {
    status: 200,
    body: {
      jobs,
      next_cursor: next < found.length ? String(next) : null,
      title_fallback: null,
      keyword_fallback: null,
    },
    costMicros: readJobPagePrice(jobs.length),
    isMiss: jobs.length === 0,
  };
}

function answerJobCount(parameters: Parameters): ProviderAnswer | null {
  const { data } = countSchema.safeParse(parameters);
  const known = data?.company_domains.filter((domain) => companiesByDomain.has(domain));
  return known === undefined
    ? null
    : { status: 200, body: { cost: known.length * 12 }, costMicros: 0, isMiss: false };
}

function answerPageReader({ url }: Parameters): ProviderAnswer | null {
  return typeof url === 'string' && URL.canParse(url)
    ? {
        status: 200,
        body: { success: true, data: { html: '<main></main>', metadata: { statusCode: 200 } } },
        costMicros: 1000,
        isMiss: false,
      }
    : null;
}

export function answerJobs(
  endpointId: SignalSourceId,
  parameters: Parameters,
): ProviderAnswer | null {
  switch (endpointId) {
    case jobSearchId:
      return answerJobSearch(parameters);
    case jobCountId:
      return answerJobCount(parameters);
    default:
      return answerPageReader(parameters);
  }
}
