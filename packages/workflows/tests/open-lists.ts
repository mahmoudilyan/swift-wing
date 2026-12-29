import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  createDatabase,
  ensureWorkspace,
  importLeads,
  listLeads,
  listLiveColumns,
  migrateDatabase,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { emptyLeadView } from '@swift-wing/shared';
import type { LeadField, RuleGroup } from '@swift-wing/shared';
import type { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, Worker } from '@temporalio/worker';
import type { WorkerOptions } from '@temporalio/worker';
import { afterAll } from 'vitest';
import { areas } from '../src/areas/areas.ts';
import { collectActivities } from '../src/areas/collect-activities.ts';
import { createSignaler } from '../src/client/create-signaler.ts';
import type { AreaContext } from '../src/index.ts';

export async function openDatabase() {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  afterAll(close);
  return database;
}

type Database = Awaited<ReturnType<typeof openDatabase>>;

export function createWorkspace(database: Database, monthlyAllowanceMicros: number | null = null) {
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros,
  });
}

export async function importList(
  database: Database,
  {
    workspaceId,
    fields,
    rows,
  }: { workspaceId: string; fields: readonly LeadField[]; rows: readonly (readonly string[])[] },
) {
  const result = await importLeads(database, {
    workspaceId,
    requestId: randomUUID(),
    destination: { name: 'Leads' },
    fileName: 'leads.csv',
    fileColumns: fields,
    targets: fields.map((field) => ({ kind: 'field', field })),
    rows: rows.map((cells, index) => ({
      lineNumber: index + 2,
      cells,
      original: cells,
      summary: '',
    })),
    rejections: [],
  });
  if (result.status !== 'imported') {
    throw new Error(result.status);
  }
  return result.listId;
}

export async function listValues(
  database: Database,
  { workspaceId, listId, columnName }: { workspaceId: string; listId: string; columnName: string },
) {
  const list = { workspaceId, sheetId: listId, view: emptyLeadView };
  const [columns, page] = await Promise.all([
    listLiveColumns(database, listId),
    listLeads(database, { ...list, offset: 0, limit: 10_000 }),
  ]);
  const column = columns.find(({ name }) => name === columnName);
  return page?.leads.map(({ values }) => values[column?.key ?? 0] ?? '') ?? [];
}

export function listNames(database: Database, workspaceId: string, listId: string) {
  return listValues(database, { workspaceId, listId, columnName: 'Name' });
}

const workflowBundle = bundleWorkflowCode({
  workflowsPath: fileURLToPath(new URL('../src/workflows.ts', import.meta.url)),
  logger: {
    log: () => undefined,
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: console.warn,
    error: console.error,
  },
});

export async function createListWorkers(
  { nativeConnection, client }: TestWorkflowEnvironment,
  {
    database,
    dataSource,
    checkSite = () => Promise.reject(new Error('No website may be read')),
    signalWithStart = createSignaler({ client, log: console.error }),
    ...workerOptions
  }: Pick<AreaContext, 'database' | 'dataSource'> &
    Partial<Pick<AreaContext, 'checkSite' | 'signalWithStart'>> &
    Pick<WorkerOptions, 'maxCachedWorkflows'>,
) {
  const activities = collectActivities(areas, {
    checkSite,
    database,
    dataSource,
    environment: {},
    log: () => undefined,
    now: () => new Date(),
    readCareers: () => Promise.reject(new Error('No website may be read')),
    signalDailyLimitMicros: 0,
    signalWithStart,
  });
  const queues = ['lists', 'people-search', 'maintenance'] as const;
  const bundle = await workflowBundle;
  const workers = await Promise.all(
    queues.map((taskQueue) =>
      Worker.create({
        connection: nativeConnection,
        taskQueue,
        workflowBundle: bundle,
        activities: activities[taskQueue],
        ...workerOptions,
      }),
    ),
  );
  return {
    activities,
    signalWithStart,
    runUntil: async <Result>(work: () => Promise<Result>) => {
      const [first, ...others] = workers;
      if (first === undefined) {
        throw new Error('There is no worker');
      }
      const runs = others.map((worker) => worker.run());
      try {
        return await first.runUntil(work);
      } finally {
        for (const worker of others) {
          worker.shutdown();
        }
        await Promise.all(runs);
      }
    },
  };
}

export function searchFor(...rules: RuleGroup['rules']): RuleGroup {
  return { kind: 'group', id: 'top', match: 'all', rules };
}

export async function readHistory(
  { client }: TestWorkflowEnvironment,
  workflowId: string,
): Promise<string> {
  const history = await client.workflow.getHandle(workflowId).fetchHistory();
  const texts: string[] = [];
  JSON.stringify(history, (_key, value: unknown) => {
    if (value instanceof Uint8Array) {
      texts.push(Buffer.from(value).toString());
    } else if (typeof value === 'string') {
      texts.push(value);
    }
    return value;
  });
  return texts.join('\n');
}
