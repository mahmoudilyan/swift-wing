import { randomUUID } from 'node:crypto';
import multipart from '@fastify/multipart';
import {
  claimDataSource,
  createDatabase,
  ensureWorkspace,
  migrateDatabase,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import type { RuleGroup } from '@swift-wing/shared';
import fastify from 'fastify';
import { afterAll } from 'vitest';
import type { z } from 'zod';
import { answerError } from '../src/answer-error.ts';
import { registerCompanySearchRoutes } from '../src/companies/register-company-search-routes.ts';
import { registerColumnRoutes } from '../src/columns/register-column-routes.ts';
import { registerImportRoutes } from '../src/imports/register-import-routes.ts';
import { registerLeadRoutes } from '../src/leads/register-lead-routes.ts';
import { registerListRoutes } from '../src/lists/register-list-routes.ts';
import type { ListRouteOptions } from '../src/lists/register-list-routes.ts';
import { registerToolRoutes } from '../src/lists/register-tool-routes.ts';
import { registerSearchRoutes } from '../src/people/register-search-routes.ts';

export async function openListApi({ longestWaitMs = 1000 } = {}) {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  await claimDataSource(database, { mode: 'sample', at: new Date() });
  const signals: string[] = [];
  const temporal: { isReachable: boolean; onSignal: (workflowId: string) => Promise<void> } = {
    isReachable: true,
    onSignal: () => Promise.resolve(),
  };
  const server = fastify();
  server.setErrorHandler(answerError);
  await server.register(multipart, { attachFieldsToBody: true });
  const options: ListRouteOptions & { longestWaitMs: number } = {
    database,
    longestWaitMs,
    storeSeconds: 2,
    requireWorkspace: ({ headers }) => Promise.resolve(String(headers['x-workspace'])),
    signalWithStart: async (_workflow, { workflowId }) => {
      signals.push(workflowId);
      await temporal.onSignal(workflowId);
      return temporal.isReachable;
    },
  };
  registerListRoutes(server, options);
  registerImportRoutes(server, options);
  registerSearchRoutes(server, options);
  registerToolRoutes(server, options);
  registerCompanySearchRoutes(server, options);
  const areaOptions = { ...options, isEnrichmentAvailable: () => Promise.resolve(false) };
  registerLeadRoutes(server, areaOptions);
  registerColumnRoutes(server, areaOptions);
  const address = await server.listen({ host: '127.0.0.1', port: 0 });
  afterAll(async () => {
    await server.close();
    await close();
  });

  async function openWorkspace(monthlyAllowanceMicros: number | null = null) {
    const workspaceId = await ensureWorkspace(database, {
      clerkOrganizationId: `org_${randomUUID()}`,
      monthlyAllowanceMicros,
    });
    async function send(method: string, path: string, body?: FormData | object) {
      const isJson = body !== undefined && !(body instanceof FormData);
      const response = await fetch(`${address}${path}`, {
        method,
        headers: {
          'x-workspace': workspaceId,
          ...(isJson ? { 'content-type': 'application/json' } : {}),
        },
        ...(body === undefined ? {} : { body: isJson ? JSON.stringify(body) : body }),
      });
      const text = await response.text();
      const answer: unknown = text === '' ? undefined : JSON.parse(text);
      return { status: response.status, body: answer };
    }
    return {
      workspaceId,
      send,
      async read<Schema extends z.ZodType>(
        schema: Schema,
        ...request: Parameters<typeof send>
      ): Promise<z.output<Schema>> {
        const { status, body } = await send(...request);
        if (status >= 300) {
          throw new Error(`${String(status)} ${JSON.stringify(body)}`);
        }
        return schema.parse(body);
      },
    };
  }

  return { database, signals, temporal, openWorkspace };
}

export type TestWorkspace = Awaited<
  ReturnType<Awaited<ReturnType<typeof openListApi>>['openWorkspace']>
>;

type ImportFields = {
  columns?: readonly object[];
  agreement?: object;
  requestId?: string;
  name?: string;
  listId?: string;
};

export function createImportForm(
  content: string,
  { agreement, columns, ...fields }: ImportFields = {},
  fileName = 'partner-referrals.csv',
): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value);
  }
  if (columns !== undefined) {
    form.set('columns', JSON.stringify(columns));
  }
  if (agreement !== undefined) {
    form.set('agreement', JSON.stringify(agreement));
  }
  form.set('file', new File([content], fileName, { type: 'text/csv' }));
  return form;
}

export function titleRules(...values: string[]): RuleGroup {
  return {
    kind: 'group',
    id: 'top',
    match: 'all',
    rules: [{ kind: 'rule', id: 'a', field: 'job_title', operator: 'any_of', values }],
  };
}
