import { randomUUID } from 'node:crypto';
import type { CareersAnswer, SignalSettings } from '@swift-wing/shared';
import type { AreaContext } from '../src/index.ts';
import { answerWith, openSourceWorker } from './source-world.ts';
import type { Database, Rules } from './source-world.ts';

type Hiring = Extract<SignalSettings, { kind: 'job_posted' }>;
type Watch = Rules & {
  domains: readonly string[];
  words?: string[];
  lookIn?: Hiring['lookIn'];
};

export const jobSearch = 'hirebase.jobs.new';
export const jobCount = 'hirebase.jobs.search.count';
export const pageReader = 'firecrawl.web.scrape';

export function openHiringWorker(database: Database, change: Partial<AreaContext> = {}) {
  const careers = new Map<string, CareersAnswer>();
  const visited: string[] = [];
  const worker = openSourceWorker(database, {
    readCareers: ({ domain }) => {
      visited.push(domain);
      return Promise.resolve(careers.get(domain) ?? { state: 'no_page' });
    },
    ...change,
  });
  const { asked, dateAfter, logged, runAfter, signals, track, treg } = worker;
  const { saveThatNobodyIsCustomer } = worker;

  return {
    ...{ asked, careers, dateAfter, logged, signals, treg, visited, saveThatNobodyIsCustomer },
    questions: (endpoint = jobSearch) => worker.listQuestions(endpoint),
    checkAfter: (ms: number) => runAfter('checkJobPosts', ms),
    lookAfter: (ms: number) => runAfter('checkCareersPages', ms),
    job(ms: number, facts: Record<string, unknown> = {}) {
      const savedAt = dateAfter(ms).toISOString().replace('Z', '000');
      return {
        ...{ _id: randomUUID(), job_title: 'Senior Buyer', company_link: 'noor.example' },
        ...{ application_link: 'https://jobs.example/1', location_raw: 'Riyadh' },
        ...{ date_posted: savedAt.slice(0, 10), first_ingested: savedAt, description: 'x' },
        ...facts,
      };
    },
    answerUnreadable: (times: number) => {
      const broken = answerWith({ jobs: 'x' }, 175_000);
      treg.script(
        jobSearch,
        Array.from({ length: times }, () => broken),
      );
    },
    answerJobs(jobs: readonly object[], nextCursor: string | null = null) {
      const loosened = { title_fallback: null, keyword_fallback: null };
      treg.script(jobSearch, [
        answerWith({ jobs, next_cursor: nextCursor, ...loosened }, jobs.length * 1750),
      ]);
    },
    watch: ({ domains, lookIn = 'title', words = ['Buyer'], ...rules }: Watch) =>
      track({
        fields: ['company', 'company_domain'],
        rows: domains.map((domain) => [domain, domain]),
        describe: (sheetId) => ({ kind: 'job_posted', sheetId, words, lookIn }),
        rules,
      }),
  };
}
