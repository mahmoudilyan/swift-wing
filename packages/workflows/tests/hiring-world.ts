import { randomUUID } from 'node:crypto';
import {
  createTrackedSignal,
  deleteTrackedSignal,
  indexWorkspaceChanges,
  readSignalFeed,
} from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import type { ScriptedAnswer } from '@swift-wing/enrichment/fake-treg';
import { createTregClient } from '@swift-wing/enrichment/treg';
import type { CareersAnswer, SignalSettings } from '@swift-wing/shared';
import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { createSignalsActivities } from '../src/areas/signals-activities.ts';
import type { AreaContext } from '../src/index.ts';
import { createAreaContext } from './area-context.ts';
import { createWorkspace, importList } from './open-lists.ts';
import type { openDatabase } from './open-lists.ts';

type Database = Awaited<ReturnType<typeof openDatabase>>;
type Hiring = Extract<SignalSettings, { kind: 'job_posted' }>;
type Watch = {
  domains: readonly string[];
  words?: string[];
  lookIn?: Hiring['lookIn'];
  mostPerDay?: number;
  restDays?: number;
};

export const jobSearch = 'hirebase.jobs.new';
export const jobCount = 'hirebase.jobs.search.count';
export const pageReader = 'firecrawl.web.scrape';
export const hourMs = 60 * 60_000;
export const dayMs = 24 * hourMs;

const questionSchema = z.record(z.string(), z.unknown());

export function answerWith(body: object, costMicros = 0): ScriptedAnswer {
  return { kind: 'provider', status: 200, costMicros, body };
}

export function openHiringWorker(database: Database, change: Partial<AreaContext> = {}) {
  const startedAt = Date.now();
  const clock = { at: new Date(startedAt) };
  const now = () => clock.at;
  const treg = createFakeTreg({ token: 'test-token', now });
  const asked: { endpoint: string; body: Record<string, unknown> }[] = [];
  const logged: string[] = [];
  const signals: string[] = [];
  const careers = new Map<string, CareersAnswer>();
  const visited: string[] = [];
  const client = createTregClient({
    ...{ url: 'https://treg.example', token: 'test-token', now, log: () => undefined },
    fetch: async (request) => {
      const endpoint = new URL(request.url).pathname.split('/').at(-1) ?? '';
      asked.push({ endpoint, body: questionSchema.parse(await request.clone().json()) });
      return treg.handle(request);
    },
  });
  const { maintenance } = createSignalsActivities(
    createAreaContext({
      ...{ database, now, signalDailyLimitMicros: 10_000_000 },
      dataSource: { mode: 'live', treg: client, tokenFingerprint: 'test' },
      log: (_level, message) => logged.push(message),
      readCareers: ({ domain }) => {
        visited.push(domain);
        return Promise.resolve(careers.get(domain) ?? { state: 'no_page' });
      },
      signalWithStart: (_workflow, { workflowId }) => {
        signals.push(workflowId);
        return Promise.resolve(true);
      },
      ...change,
    }),
  );

  return {
    ...{ asked, careers, logged, signals, treg, visited },
    questions: (endpoint = jobSearch) =>
      asked.filter((question) => question.endpoint === endpoint).map(({ body }) => body),
    async checkAfter(ms: number) {
      clock.at = new Date(startedAt + ms);
      await maintenance?.['checkJobPosts']?.();
    },
    async lookAfter(ms: number) {
      clock.at = new Date(startedAt + ms);
      await maintenance?.['checkCareersPages']?.();
    },
    job(ms: number, facts: Record<string, unknown> = {}) {
      const savedAt = new Date(startedAt + ms).toISOString();
      return {
        ...{ _id: randomUUID(), job_title: 'Senior Buyer', company_link: 'noor.example' },
        ...{ application_link: 'https://jobs.example/1', location_raw: 'Riyadh' },
        ...{ date_posted: savedAt.slice(0, 10), first_ingested: savedAt, description: 'x' },
        ...facts,
      };
    },
    answerJobs(jobs: readonly object[], nextCursor: string | null = null) {
      const loosened = { title_fallback: null, keyword_fallback: null };
      treg.script(jobSearch, [
        answerWith({ jobs, next_cursor: nextCursor, ...loosened }, jobs.length * 1750),
      ]);
    },
    async watch({ domains, lookIn = 'title', words = ['Buyer'], ...rules }: Watch) {
      const workspaceId = await createWorkspace(database);
      const sheetId = await importList(database, {
        ...{ workspaceId, fields: ['company', 'company_domain'] },
        rows: domains.map((domain) => [domain, domain]),
      });
      await indexWorkspaceChanges(database, { workspaceId });
      const created = await createTrackedSignal(database, {
        ...{ workspaceId, userId: 'user_1', findProblems: () => [] },
        signal: {
          ...{ requestId: randomUUID(), name: 'Hiring', sheetId, creditsPerMonth: 100 },
          ...{ restDays: 0, mostPerDay: 50, leaveOutSheetIds: [], ...rules },
          settings: { kind: 'job_posted', sheetId, words, lookIn },
          actions: [{ type: 'find_email' }],
        },
      });
      if (created.status !== 'created') {
        throw new Error(created.status);
      }
      const { id: signalId } = created;
      onTestFinished(async () => {
        await deleteTrackedSignal(database, { workspaceId, signalId });
      });
      return async () => {
        const feed = await readSignalFeed(database, {
          ...{ workspaceId, userId: 'user_1', at: clock.at },
          ...{ search: '', filters: [], limit: 50, offset: 0 },
        });
        return feed.hits.map(({ facts, outcome, source }) => ({
          facts,
          source,
          held: outcome.state === 'held' ? outcome.reason : null,
        }));
      };
    },
  };
}
