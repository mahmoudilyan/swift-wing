import { randomUUID } from 'node:crypto';
import { clerkPlugin } from '@clerk/fastify';
import { createConnectionAccess, readConnectionSettings } from '@swift-wing/connections';
import { connectAccount, startFakePlatforms } from '@swift-wing/connections/testing';
import {
  claimDataSource,
  createDatabase,
  ensureWorkspace,
  importLeads,
  migrateDatabase,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import type { WorkflowDefinition, WorkflowStart, WorkflowStep } from '@swift-wing/shared';
import type { SignalWithStart } from '@swift-wing/workflows/client';
import fastify from 'fastify';
import { afterAll, beforeEach } from 'vitest';
import { answerError } from '../src/answer-error.ts';
import { registerWorkflowOptionRoutes } from '../src/automations/register-workflow-option-routes.ts';
import { registerWorkflowRoutes } from '../src/automations/register-workflow-routes.ts';
import { registerWorkflowTestRoutes } from '../src/automations/register-workflow-test-routes.ts';
import { registerIntegrationRoutes } from '../src/integrations/register-integration-routes.ts';
import { createRequireWorkspace } from '../src/require-workspace.ts';
import { registerSignalRoutes } from '../src/signals/register-signal-routes.ts';
import { clerk, createToken } from './session-tokens.ts';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const fields = ['name', 'company'] as const;

export function describeWorkflow(start: WorkflowStart, steps: WorkflowStep[]): WorkflowDefinition {
  return { schema: 1, timeZone: 'Europe/London', start, steps };
}

export function waitADay(): WorkflowStep {
  const until = { kind: 'duration', amount: 1, unit: 'days' } as const;
  return { id: randomUUID(), type: 'wait', until };
}

export async function openWorkflowsApi() {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  await claimDataSource(database, { mode: 'live', at: new Date() });
  const clock = { aheadMs: 0 };
  const now = () => new Date(Date.now() + clock.aheadMs);
  const fake = await startFakePlatforms({ now });
  const signals: string[] = [];
  const signalWithStart: SignalWithStart = (_workflow, { workflowId }) => {
    signals.push(workflowId);
    return Promise.resolve(true);
  };
  const settings = readConnectionSettings({
    APP_URL: 'http://localhost:5173',
    CONNECTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    ...fake.environment,
  });
  const access = createConnectionAccess({ database, settings, log: () => undefined, now });
  const options = {
    access,
    database,
    requireWorkspace: createRequireWorkspace({
      database,
      findOrganizationName: () => Promise.resolve('Kestrel Robotics'),
      monthlyAllowanceMicros: null,
    }),
    signalWithStart,
    webhooks: { signingKey: 'k'.repeat(32), allowsPrivate: false },
  };
  const server = fastify();
  server.setErrorHandler(answerError);
  await server.register(clerkPlugin, { ...clerk, hookName: 'onRequest' });
  registerWorkflowRoutes(server, options);
  registerWorkflowTestRoutes(server, options);
  registerWorkflowOptionRoutes(server, options);
  registerIntegrationRoutes(server, options);
  registerSignalRoutes(server, options);

  beforeEach(() => {
    signals.length = 0;
    fake.clearInterruptions();
    fake.requests.length = 0;
  });
  afterAll(async () => {
    await server.close();
    await fake.stop();
    await close();
  });

  async function openWorkspace() {
    const organizationId = `org_${randomUUID()}`;
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId: organizationId,
      monthlyAllowanceMicros: null,
    });
    const token = createToken({ organizationId, userId: `user_${randomUUID()}` });

    async function send(method: Method, url: string, payload?: object | string) {
      const response = await server.inject({
        method,
        url,
        headers: {
          authorization: `Bearer ${token}`,
          ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(payload === undefined ? {} : { payload }),
      });
      const body: unknown = response.body === '' ? undefined : response.json();
      return { status: response.statusCode, body };
    }

    async function createList(names: readonly string[]) {
      const result = await importLeads(database, {
        workspaceId,
        requestId: randomUUID(),
        destination: { name: 'Freight buyers' },
        fileName: 'buyers.csv',
        fileColumns: fields,
        targets: fields.map((field) => ({ kind: 'field', field })),
        rows: names.map((name, index) => {
          const cells = [name, 'Kestrel'];
          return { lineNumber: index + 2, cells, original: cells, summary: '' };
        }),
        rejections: [],
      });
      if (result.status !== 'imported') {
        throw new Error(result.status);
      }
      const { rows } = await database.$client.query<{ id: string }>(
        'select id from sheet_rows where sheet_id = $1 order by position',
        [result.listId],
      );
      return { sheetId: result.listId, rowIds: rows.map(({ id }) => id) };
    }

    async function create(definition: WorkflowDefinition, { isOn = false } = {}) {
      const id = randomUUID();
      const url = `/workflows/${id}`;
      const answers = [
        await send('POST', '/workflows', { requestId: id, name: 'Welcome', definition }),
        ...(isOn ? [await send('PATCH', url, { enabled: true })] : []),
      ];
      if (answers.some(({ status }) => status >= 300)) {
        throw new Error(JSON.stringify(answers));
      }
      signals.length = 0;
      return { id, url };
    }

    return {
      workspaceId,
      create,
      createList,
      send,
      connect: (platform: 'calendly' | 'hubspot' | 'slack') =>
        connectAccount({ database, access, workspaceId, platform }),
    };
  }

  return { clock, database, fake, openWorkspace, signals };
}
