import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { connectAccount, startFakePlatforms } from '@swift-wing/connections/testing';
import {
  claimDataSource,
  createDatabase,
  createEmptyList,
  createWorkflow,
  ensureWorkspace,
  findWorkflow,
  findWorkflowStatistics,
  importLeads,
  migrateDatabase,
  saveWorkflow,
  switchWorkflow,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import type { LeadField, WorkflowDefinition } from '@swift-wing/shared';
import { activityInfo } from '@temporalio/activity';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, DefaultLogger, Runtime, Worker } from '@temporalio/worker';
import { afterAll, beforeAll, beforeEach, vi } from 'vitest';
import {
  createAutomationActivities,
  createAutomationTestActivities,
  createAutomationTools,
} from '../src/areas/automations-activities.ts';
import type { AutomationTools } from '../src/automations/automation-tools.ts';
import { createDispatchOnce } from '../src/automations/dispatch-once.ts';
import type { SignalWithStart } from '../src/client/create-signaler.ts';
import type { AreaContext, TaskQueue } from '../src/index.ts';
import { createAreaContext } from './area-context.ts';
import { startWebhookReceiver } from './webhook-receiver.ts';

const fields = ['name', 'company', 'work_email', 'country'] as const satisfies readonly LeadField[];
export type AutomationLead = Partial<Record<(typeof fields)[number], string>>;
type WorkerOptions = {
  tools?: Partial<AutomationTools>;
  others?: Partial<Record<TaskQueue, object>>;
};

const workflowBundle = bundleWorkflowCode({
  workflowsPath: fileURLToPath(new URL('../src/workflows.ts', import.meta.url)),
});

function readActivityTime() {
  try {
    return activityInfo().currentAttemptScheduledTimestampMs;
  } catch {
    return undefined;
  }
}

export async function openAutomations() {
  Runtime.install({
    logger: new DefaultLogger('ERROR'),
    telemetryOptions: { logging: { filter: 'ERROR' } },
  });
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  const clock = { aheadMs: 0 };
  const fake = await startFakePlatforms();
  const receiver = await startWebhookReceiver();
  const log = vi.fn<AreaContext['log']>();
  let temporal: TestWorkflowEnvironment;
  const signalWithStart: SignalWithStart = async (workflow, options) => {
    await temporal.client.workflow.signalWithStart(workflow, options);
    return true;
  };
  const context = createAreaContext({
    database,
    log,
    signalWithStart,
    environment: {
      APP_URL: 'http://localhost:5173',
      CONNECTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      AUTOMATION_SIGNING_KEY: 'k'.repeat(32),
      AUTOMATION_ALLOW_PRIVATE_WEBHOOKS: 'true',
      ...fake.environment,
    },
    now: () => new Date(readActivityTime() ?? Date.now() + clock.aheadMs),
  });
  const tools = createAutomationTools(context);

  beforeAll(async () => {
    await claimDataSource(database, { mode: 'live', at: new Date() });
    temporal = await TestWorkflowEnvironment.createTimeSkipping();
  });
  beforeEach(() => {
    fake.clearInterruptions();
    fake.requests.length = 0;
    fake.messages.length = 0;
    fake.contacts.clear();
    receiver.reset();
    log.mockClear();
  });
  afterAll(async () => {
    await temporal.teardown();
    await fake.stop();
    receiver.stop();
    await close();
  });

  async function query<Row extends object>(text: string, values: readonly unknown[] = []) {
    const { rows } = await database.$client.query<Row>(text, [...values]);
    return rows;
  }

  function createWorkspace(monthlyAllowanceMicros: number | null = null) {
    return ensureWorkspace(database, {
      clerkOrganizationId: `org_${randomUUID()}`,
      monthlyAllowanceMicros,
    });
  }

  async function createList(workspaceId: string, name = 'Clinic owners') {
    const created = await createEmptyList(database, { workspaceId, requestId: randomUUID(), name });
    if (created.status !== 'created') {
      throw new Error(created.status);
    }
    return created.listId;
  }

  async function addLeads(
    list: { workspaceId: string; sheetId: string },
    leads: readonly AutomationLead[],
  ) {
    const existing = await query<{ id: string; field: LeadField }>(
      'select id, field from sheet_columns where sheet_id = $1 and deleted_at is null',
      [list.sheetId],
    );
    const result = await importLeads(database, {
      workspaceId: list.workspaceId,
      requestId: randomUUID(),
      destination: { listId: list.sheetId },
      fileName: 'leads.csv',
      fileColumns: fields,
      targets: fields.map((field) => {
        const column = existing.find((candidate) => candidate.field === field);
        return column === undefined
          ? { kind: 'field', field }
          : { kind: 'column', columnId: column.id };
      }),
      rows: leads.map((lead, index) => {
        const cells = fields.map((field) => lead[field] ?? '');
        return { lineNumber: index + 2, cells, original: cells, summary: '' };
      }),
      rejections: [],
    });
    if (result.status !== 'imported') {
      throw new Error(result.status);
    }
  }

  async function createAutomation(workspaceId: string, definition: WorkflowDefinition) {
    const workflowId = randomUUID();
    const reference = { workspaceId, workflowId };
    await createWorkflow(database, {
      workspaceId,
      userId: 'user_1',
      requestId: workflowId,
      name: 'Route <new> leads',
      definition,
    });
    const turn = (enabled: boolean) =>
      switchWorkflow(database, { ...reference, enabled, findProblems: () => [] });
    await turn(true);

    async function read() {
      const workflow = await findWorkflow(database, reference);
      if (workflow === undefined) {
        throw new Error('The workflow is missing');
      }
      return findWorkflowStatistics(database, workflow, { at: context.now() });
    }

    return {
      ...reference,
      turn,
      read,
      save: (baseVersion: number, changed: WorkflowDefinition) =>
        saveWorkflow(database, {
          ...reference,
          userId: 'user_1',
          baseVersion,
          definition: changed,
          findProblems: () => [],
        }),
      listEnrollments: () =>
        query<{ id: string; status: string }>(
          'select id, status from workflow_enrollments where workflow_id = $1 order by id',
          [workflowId],
        ),
      listResults: () =>
        query<{ step_id: string; status: string; outcome: string; failure_code: string }>(
          'select * from workflow_step_results where workflow_id = $1 order by id',
          [workflowId],
        ),
    };
  }

  type Automation = Awaited<ReturnType<typeof createAutomation>>;

  function openActivities(changes: Partial<AutomationTools> = {}) {
    return {
      ...createAutomationActivities({ ...tools, ...changes }),
      ...createAutomationTestActivities({ ...tools, ...changes }),
    };
  }

  async function withWorker<Result>(
    work: () => Promise<Result>,
    { others = {}, tools: changes }: WorkerOptions = {},
  ): Promise<Result> {
    const queues = { automations: openActivities(changes), ...others };
    const workers = await Promise.all(
      Object.entries(queues).map(async ([taskQueue, activities]) =>
        Worker.create({
          connection: temporal.nativeConnection,
          taskQueue,
          workflowBundle: await workflowBundle,
          activities,
        }),
      ),
    );
    return workers.reduce((inner, worker) => () => worker.runUntil(inner), work)();
  }

  async function finishAll(automation: Automation) {
    for (const { id } of await automation.listEnrollments()) {
      await temporal.client.workflow.getHandle(`automation-enrollment-${id}`).result();
    }
    clock.aheadMs = (await temporal.currentTimeMs()) - Date.now();
  }

  async function readHistories(automation: Automation) {
    const texts: string[] = [];
    for (const { id } of await automation.listEnrollments()) {
      const handle = temporal.client.workflow.getHandle(`automation-enrollment-${id}`);
      const history = await handle.fetchHistory();
      JSON.stringify(history, (_key, value: unknown) => {
        if (value instanceof Uint8Array) {
          texts.push(Buffer.from(value).toString());
        }
        return value;
      });
      texts.push(JSON.stringify(history));
    }
    return texts.join('\n');
  }

  return {
    addLeads,
    clock,
    connect: (workspaceId: string, platform: 'hubspot' | 'slack' | 'linkedin') =>
      connectAccount({ database, access: tools.access, workspaceId, platform }),
    context,
    createAutomation,
    createList,
    createWorkspace,
    database,
    dispatchOnce: createDispatchOnce(tools),
    fake,
    finishAll,
    getTemporal: () => temporal,
    log,
    openActivities,
    query,
    readHistories,
    receiver,
    signalWithStart,
    tools,
    withWorker,
  };
}
