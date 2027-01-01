import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  createDatabase,
  ensureEnrichmentColumn,
  ensureWorkspace,
  findRun,
  importLeads,
  listLeads,
  listLiveColumns,
  listRunCells,
  migrateDatabase,
  saveSettings,
  startColumnRun,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { isAboutWebsite } from '@swift-wing/shared';
import type { ColumnOutput } from '@swift-wing/shared';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { DefaultLogger, Runtime, Worker } from '@temporalio/worker';
import { afterAll, beforeAll } from 'vitest';
import { createEnrichmentRunActivities } from '../src/runs/enrichment-run-activities.ts';
import type { EnrichmentRunActivities } from '../src/runs/enrichment-run-activities.ts';
import type { LookupContext } from '../src/runs/lookup-context.ts';
import type { RunInput } from '../src/runs/run-steps.ts';
import { enrichmentTaskQueue } from '../src/task-queues.ts';
import { enrichmentRun } from '../src/workflows.ts';

type LeadValues = readonly [name: string, companyOrWebsite: string];

type ListOptions = {
  leads: readonly LeadValues[];
  output?: ColumnOutput;
  monthlyAllowanceMicros?: number | null;
  leadLimitMicros?: number | null;
};

type WorkerOptions = {
  source: LookupContext['source'];
  checkSite?: LookupContext['checkSite'];
  log?: LookupContext['log'];
  change?: (activities: EnrichmentRunActivities) => Partial<EnrichmentRunActivities>;
};

function readSecondColumn(output: ColumnOutput) {
  if (output === 'personal_email') {
    return { field: 'linkedin_url', input: 'linkedin_url' } as const;
  }
  return isAboutWebsite(output)
    ? ({ field: 'company_domain', input: 'domain' } as const)
    : ({ field: 'company', input: 'company' } as const);
}

const readNoWebsite = () => Promise.reject(new Error('No website may be read'));

export async function openTestDatabase() {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  afterAll(close);
  return database;
}

export async function openRunFixture(
  createEnvironment = () => TestWorkflowEnvironment.createTimeSkipping(),
) {
  Runtime.install({ logger: new DefaultLogger('ERROR') });
  const database = await openTestDatabase();
  let environment: TestWorkflowEnvironment;

  beforeAll(async () => {
    environment = await createEnvironment();
  });

  afterAll(async () => {
    await environment.teardown();
  });

  async function createList({
    leadLimitMicros,
    leads,
    monthlyAllowanceMicros = null,
    output = 'work_email',
  }: ListOptions) {
    const second = readSecondColumn(output);
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId: `org_${randomUUID()}`,
      monthlyAllowanceMicros,
    });
    if (leadLimitMicros !== undefined) {
      await saveSettings(database, {
        workspaceId,
        clerkUserId: 'user_owner',
        workspace: { name: 'Clinics', runLimitMicros: 1_000_000, leadLimitMicros },
      });
    }
    const imported = await importLeads(database, {
      workspaceId,
      requestId: randomUUID(),
      destination: { name: 'Clinic owners' },
      fileName: 'leads.csv',
      fileColumns: ['Name', 'Company'],
      targets: [
        { kind: 'field', field: 'name' },
        { kind: 'field', field: second.field },
      ],
      rows: leads.map((cells, index) => ({
        lineNumber: index + 2,
        cells,
        original: cells,
        summary: cells.join(', '),
      })),
      rejections: [],
    });
    if (imported.status !== 'imported') {
      throw new Error(`The import was refused: ${imported.status}`);
    }
    const sheetId = imported.listId;
    const [name, other] = await listLiveColumns(database, sheetId);
    const reference = { workspaceId, sheetId };

    async function addColumn(wanted: ColumnOutput) {
      const added = await ensureEnrichmentColumn(database, {
        ...reference,
        output: wanted,
        inputs: [
          { name: 'name', columnId: name?.id ?? '' },
          { name: second.input, columnId: other?.id ?? '' },
        ],
      });
      if (added.status !== 'added') {
        throw new Error(`The column was not added: ${added.status}`);
      }
      const { columnId } = added;
      const columns = await listLiveColumns(database, sheetId);
      const key = String(columns.find(({ id }) => id === columnId)?.key);
      return { columnId, ...describeColumn(columnId, key) };
    }

    function describeColumn(columnId: string, key: string) {
      return {
        readLeads: async () => {
          const page = await listLeads(database, {
            ...reference,
            view: { search: '', filters: [], sort: null },
            offset: 0,
            limit: 200,
          });
          return (page?.leads ?? []).map(({ cells, costMicros, id, values }) => ({
            id,
            value: values[key],
            costMicros,
            ...cells[key],
          }));
        },
        startRun: async (limitMicros: number | null = 1_000_000) => {
          const started = await startColumnRun(database, {
            ...reference,
            columnId,
            selection: { kind: 'all' },
            include: { failed: false, notFound: false, found: false, typed: false },
            limitMicros,
          });
          if (started.status !== 'started') {
            throw new Error(`The run did not start: ${started.status}`);
          }
          return { workspaceId, runId: started.runId };
        },
      };
    }

    return { ...reference, addColumn, ...(await addColumn(output)) };
  }

  async function withWorker<Result>(
    { change, checkSite = readNoWebsite, log = () => undefined, source }: WorkerOptions,
    work: () => Promise<Result>,
  ) {
    const activities = createEnrichmentRunActivities({
      checkSite,
      database,
      log,
      now: () => new Date(),
      source,
    });
    const worker = await Worker.create({
      connection: environment.nativeConnection,
      taskQueue: enrichmentTaskQueue,
      workflowsPath: fileURLToPath(new URL('../src/workflows.ts', import.meta.url)),
      activities: { ...activities, ...change?.(activities) },
    });
    return worker.runUntil(work);
  }

  function signal(run: RunInput) {
    return environment.client.workflow.signalWithStart(enrichmentRun, {
      taskQueue: enrichmentTaskQueue,
      workflowId: `enrichment-run-${run.runId}`,
      args: [run],
      signal: 'runChanged',
      signalArgs: [],
    });
  }

  async function runToRest(run: RunInput) {
    const handle = await signal(run);
    await handle.result();
    return readRun(run);
  }

  async function readRun(run: RunInput) {
    const found = await findRun(database, run);
    if (found === undefined) {
      throw new Error('The run does not exist');
    }
    return found;
  }

  return {
    database,
    getEnvironment: () => environment,
    createList,
    listCells: (run: RunInput) => listRunCells(database, run),
    readRun,
    runToRest,
    signal,
    withWorker,
  };
}
