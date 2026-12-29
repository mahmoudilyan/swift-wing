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
import type { LeadField, SignalSettings } from '@swift-wing/shared';
import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { createSignalsActivities } from '../src/areas/signals-activities.ts';
import type { AreaContext } from '../src/index.ts';
import { createAreaContext } from './area-context.ts';
import { createWorkspace, importList } from './open-lists.ts';
import type { openDatabase } from './open-lists.ts';

export type Database = Awaited<ReturnType<typeof openDatabase>>;
type Watch = {
  fields: readonly LeadField[];
  rows: readonly (readonly string[])[];
  describe: (sheetId: string) => SignalSettings;
  rules?: { mostPerDay?: number; restDays?: number; creditsPerMonth?: number };
};

export const hourMs = 60 * 60_000;
export const dayMs = 24 * hourMs;

const questionSchema = z.record(z.string(), z.unknown());

export function answerWith(body: object, costMicros = 0): ScriptedAnswer {
  return { kind: 'provider', status: 200, costMicros, body };
}

async function readQuestion(request: Request) {
  const { pathname, searchParams } = new URL(request.url);
  const body = request.method === 'GET' ? Object.fromEntries(searchParams) : await request.json();
  return { endpoint: pathname.split('/').at(-1) ?? '', body: questionSchema.parse(body) };
}

export function openSourceWorker(database: Database, change: Partial<AreaContext> = {}) {
  const startedAt = Date.now();
  const clock = { at: new Date(startedAt) };
  const now = () => clock.at;
  const treg = createFakeTreg({ token: 'test-token', now });
  const asked: { endpoint: string; body: Record<string, unknown> }[] = [];
  const logged: string[] = [];
  const signals: string[] = [];
  const client = createTregClient({
    ...{ url: 'https://treg.example', token: 'test-token', now, log: () => undefined },
    fetch: async (request) => {
      asked.push(await readQuestion(request.clone()));
      return treg.handle(request);
    },
  });
  const { maintenance } = createSignalsActivities(
    createAreaContext({
      ...{ database, now, signalDailyLimitMicros: 10_000_000 },
      dataSource: { mode: 'live', treg: client, tokenFingerprint: 'test' },
      log: (_level, message) => logged.push(message),
      signalWithStart: (_workflow, { workflowId }) => {
        signals.push(workflowId);
        return Promise.resolve(true);
      },
      ...change,
    }),
  );

  return {
    ...{ asked, logged, signals, treg },
    dateAfter: (ms: number) => new Date(startedAt + ms),
    listQuestions: (endpoint: string) =>
      asked.filter((question) => question.endpoint === endpoint).map(({ body }) => body),
    runAfter: async (job: string, ms: number) => {
      clock.at = new Date(startedAt + ms);
      await maintenance?.[job]?.();
    },
    track: async ({ describe, fields, rows, rules }: Watch) => {
      const workspaceId = await createWorkspace(database);
      const sheetId = await importList(database, { workspaceId, fields, rows });
      await indexWorkspaceChanges(database, { workspaceId });
      const created = await createTrackedSignal(database, {
        ...{ workspaceId, userId: 'user_1', findProblems: () => [] },
        signal: {
          ...{ requestId: randomUUID(), name: 'Signal', sheetId, creditsPerMonth: 100 },
          ...{ restDays: 0, mostPerDay: 50, leaveOutSheetIds: [], leaveOutCustomers: false },
          ...rules,
          settings: describe(sheetId),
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
