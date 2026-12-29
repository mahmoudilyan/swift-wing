import { foldJobWords, readDomain, readHtmlText, remotePlace } from '@swift-wing/shared';
import { z } from 'zod';
import { mostJobCompanies } from '../job-query.ts';
import type { JobPost, JobPostPage, JobPostQuery } from '../job-query.ts';
import { cleanText } from './clean-text.ts';
import type { AnswerReading, CallReader } from './outcomes.ts';

export const jobSearchId = 'hirebase.jobs.new';
export const jobCountId = 'hirebase.jobs.search.count';

const remoteMark = 'TELECOMMUTE';

const instantInUtc = z.iso
  .datetime({ offset: true, local: true })
  .transform((time) => new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(time) ? time : `${time}Z`))
  .pipe(z.date().min(new Date(1)));
const text = z.string().nullish().catch(null);
const texts = z.array(z.string()).nullish().catch(null);
const jobSchema = z.object({
  _id: z.string().min(1),
  job_title: z.string(),
  application_link: z.url({ protocol: /^https?$/, normalize: true }),
  company_link: z.string(),
  first_ingested: instantInUtc,
  date_posted: z.iso.date().nullish().catch(null),
  location_raw: text,
  locations: z
    .array(z.object({ city: text, country: text }))
    .nullish()
    .catch(null),
  description: text,
  technologies: texts,
  skills: texts,
  benefits: texts,
});
type Job = z.output<typeof jobSchema>;

const pageSchema = z.object({
  jobs: z.array(z.unknown()),
  next_cursor: z.string().min(1).nullish(),
  title_fallback: z.unknown().optional(),
  keyword_fallback: z.unknown().optional(),
});
const countSchema = z.object({ cost: z.number().int().min(0) });

function readPlace({ location_raw, locations }: Job) {
  const parts = cleanText(location_raw).split(/\s*;\s*/);
  const places = parts.filter((part) => part !== '' && part !== remoteMark);
  if (places.length > 0) {
    return places.join('; ');
  }
  const [first] = locations ?? [];
  const known = [first?.city, first?.country].map(cleanText).filter((part) => part !== '');
  return known.join(', ') || (parts.includes(remoteMark) ? remotePlace : '');
}

function readText({ benefits, description, skills, technologies }: Job) {
  const parts = [description, ...(technologies ?? []), ...(skills ?? []), ...(benefits ?? [])];
  return readHtmlText(parts.map(cleanText).join(' '));
}

function readPost(item: unknown): JobPost[] {
  const { data: job } = jobSchema.safeParse(item);
  const companyDomain = readDomain(job?.company_link ?? '');
  const title = readHtmlText(cleanText(job?.job_title));
  if (job === undefined || companyDomain === undefined || title === '') {
    return [];
  }
  const { date_posted, first_ingested } = job;
  return [
    {
      id: job._id,
      title,
      text: readText(job),
      link: job.application_link,
      place: readPlace(job),
      publishedOn: date_posted ?? first_ingested.toISOString().slice(0, 10),
      savedAt: first_ingested,
      companyDomain,
    },
  ];
}

function isUsed(fallback: unknown) {
  return fallback !== null && fallback !== undefined && fallback !== false;
}

function readPage(body: unknown): AnswerReading<JobPostPage> {
  const { data: page } = pageSchema.safeParse(body);
  if (page === undefined) {
    return { kind: 'unreadable' };
  }
  const isLoosened = isUsed(page.title_fallback) || isUsed(page.keyword_fallback);
  const paidPosts = page.jobs.length;
  return {
    kind: 'found',
    value: isLoosened
      ? { posts: [], cursor: null, paidPosts }
      : { posts: page.jobs.flatMap(readPost), cursor: page.next_cursor ?? null, paidPosts },
  };
}

export const jobPageReader: CallReader<JobPostPage> = {
  isFree: false,
  missStatuses: [],
  throttleStatuses: [429],
  read: readPage,
};

export const jobCountReader: CallReader<number> = {
  isFree: true,
  missStatuses: [],
  throttleStatuses: [429],
  read: (body) => {
    const { data } = countSchema.safeParse(body);
    return data === undefined ? { kind: 'unreadable' } : { kind: 'found', value: data.cost };
  },
};

function describeCompanies(domains: readonly string[]) {
  const isAllowed = domains.length > 0 && domains.length <= mostJobCompanies;
  if (!isAllowed || domains.some((domain) => readDomain(domain) !== domain)) {
    throw new Error(
      `A search for job posts needs 1 to ${String(mostJobCompanies)} website addresses.`,
    );
  }
  return { company_domains: domains };
}

function quote(words: string) {
  return `"${words.replaceAll('"', ' ').replaceAll(/\s+/g, ' ').trim()}"`;
}

function describeWords({ question, words }: Pick<JobPostQuery, 'question' | 'words'>) {
  if (words.length === 0 || words.some((phrase) => foldJobWords(phrase) === '')) {
    throw new Error('A search for job posts needs words.');
  }
  const phrases = words.map(quote);
  return question === 'title' ? { job_titles: phrases } : { keywords: phrases };
}

export function describeJobSearch(query: JobPostQuery) {
  return {
    ...describeCompanies(query.companyDomains),
    ingested_after: query.from.toISOString(),
    ingested_before: query.to.toISOString(),
    sort_by: 'first_ingested',
    sort_order: 'asc',
    limit: query.limit,
    ...describeWords(query),
    ...(query.cursor === null ? {} : { cursor: query.cursor }),
  };
}

export function describeJobCount(domain: string) {
  return { ...describeCompanies([domain]), limit: 0 };
}
