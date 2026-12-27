import { randomUUID } from 'node:crypto';
import {
  claimDataSource,
  createDatabase,
  ensureWorkspace,
  importLeads,
  listLiveColumns,
  listLeads,
  migrateDatabase,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { createdColumnSchema, startedRunSchema } from '@swift-wing/shared';
import type { RunGroups } from '@swift-wing/shared';
import type { SignalWithStart } from '@swift-wing/workflows/client';
import fastify from 'fastify';
import { afterAll, vi } from 'vitest';
import type { Mock } from 'vitest';
import { answerError } from '../src/answer-error.ts';
import { registerColumnRoutes } from '../src/columns/register-column-routes.ts';
import { registerLeadRoutes } from '../src/leads/register-lead-routes.ts';
import { registerRunRoutes } from '../src/runs/register-run-routes.ts';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export const noGroups: RunGroups = { failed: false, notFound: false, found: false, typed: false };
export const threeLeads = [
  ['Ada Lovelace', 'Engines'],
  ['Grace Hopper', 'Compilers, Inc.'],
  ['Alan Turing', '=1+1'],
];

export async function openAreaServer() {
  const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(connectionString);
  const { database, close } = createDatabase(connectionString, console.error);
  await claimDataSource(database, { mode: 'sample', at: new Date() });
  const signalWithStart: Mock<SignalWithStart> = vi.fn<SignalWithStart>().mockResolvedValue(true);
  const isEnrichmentAvailable: Mock<() => Promise<boolean>> = vi
    .fn<() => Promise<boolean>>()
    .mockResolvedValue(true);
  const server = fastify();
  server.setErrorHandler(answerError);
  const options = {
    database,
    isEnrichmentAvailable,
    signalWithStart,
    requireWorkspace: ({ headers }: { headers: Record<string, unknown> }) =>
      Promise.resolve(String(headers['x-workspace'])),
  };
  registerLeadRoutes(server, options);
  registerColumnRoutes(server, options);
  registerRunRoutes(server, options);

  afterAll(async () => {
    await server.close();
    await close();
  });

  async function send(workspaceId: string, method: Method, url: string, body?: object) {
    const response = await server.inject({
      method,
      url,
      headers: { 'x-workspace': workspaceId },
      ...(body === undefined ? {} : { payload: body }),
    });
    const isJson = String(response.headers['content-type']).startsWith('application/json');
    return {
      status: response.statusCode,
      headers: response.headers,
      text: response.body,
      body: isJson ? response.json<unknown>() : undefined,
    };
  }

  function createWorkspace(monthlyAllowanceMicros: number | null = null) {
    return ensureWorkspace(database, {
      clerkOrganizationId: `org_${randomUUID()}`,
      monthlyAllowanceMicros,
    });
  }

  async function createList(rows: string[][] = threeLeads) {
    const workspaceId = await createWorkspace();
    const imported = await importLeads(database, {
      workspaceId,
      requestId: randomUUID(),
      destination: { name: 'Clinic owners, Zürich' },
      fileName: 'leads.csv',
      fileColumns: ['Name', 'Company'],
      targets: [
        { kind: 'field', field: 'name' },
        { kind: 'field', field: 'company' },
      ],
      rows: rows.map((cells, index) => ({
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
    const [name, company] = await listLiveColumns(database, sheetId);
    if (name === undefined || company === undefined) {
      throw new Error('The columns were not imported');
    }
    const page = await listLeads(database, {
      workspaceId,
      sheetId,
      view: { search: '', filters: [], sort: null },
      offset: 0,
      limit: 200,
    });
    const rowIds = (page?.leads ?? []).map(({ id }) => id);
    const url = `/lists/${sheetId}`;
    return {
      workspaceId,
      sheetId,
      url,
      rowIds,
      rowUrl: (index: number) => `${url}/rows/${rowIds[index] ?? ''}`,
      nameColumnId: name.id,
      companyColumnId: company.id,
      send: (method: Method, path: string, body?: object) => send(workspaceId, method, path, body),
    };
  }

  async function createEnrichedList(rows?: string[][]) {
    const list = await createList(rows);
    const created = await list.send('POST', `${list.url}/enrichment-columns`, {
      output: 'work_email',
      inputs: { name: list.nameColumnId, company: list.companyColumnId },
    });
    const { columnId } = createdColumnSchema.parse(created.body);
    const columnUrl = `${list.url}/columns/${columnId}`;

    async function startRun(limitMicros = 100_000) {
      const started = await list.send('POST', `${columnUrl}/runs`, {
        selection: { kind: 'all' },
        include: noGroups,
        limitMicros,
      });
      const { runId } = startedRunSchema.parse(started.body);
      return { workspaceId: list.workspaceId, runId };
    }

    return { ...list, columnId, columnUrl, startRun };
  }

  return {
    database,
    server,
    send,
    signalWithStart,
    isEnrichmentAvailable,
    createWorkspace,
    createList,
    createEnrichedList,
  };
}
