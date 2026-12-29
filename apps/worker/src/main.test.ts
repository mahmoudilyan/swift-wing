import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { connect, createServer as createServerOnTcp } from 'node:net';
import type { Socket } from 'node:net';
import { buffer } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  beginRun,
  changeRunStatus,
  createDatabase,
  ensureEnrichmentColumn,
  ensureWorkspace,
  findRun,
  importLeads,
  listLeads,
  listLiveColumns,
  migrateDatabase,
  readDataSource,
  startColumnRun,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createSignaler, signalRun } from '@swift-wing/workflows/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';

async function createMigratedDatabase() {
  const url = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
  await migrateDatabase(url);
  return url;
}

const connectionString = await createMigratedDatabase();
const { database, close } = createDatabase(connectionString, console.error);
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createLocal();
});

afterAll(async () => {
  await environment.teardown();
  await close();
});

function startWorker(settings: NodeJS.ProcessEnv) {
  const worker = spawn(process.execPath, [fileURLToPath(new URL('main.ts', import.meta.url))], {
    env: {
      PATH: process.env['PATH'],
      DATABASE_URL: connectionString,
      TEMPORAL_ADDRESS: environment.address,
      ...settings,
    },
  });
  const chunks: string[] = [];
  for (const stream of [worker.stdout, worker.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk: string) => chunks.push(chunk));
  }
  const exit = once(worker, 'exit').then(([code]: unknown[]) => code);
  return {
    exit,
    readOutput: () => chunks.join(''),
    stop: () => worker.kill('SIGTERM'),
    kill: () => worker.kill('SIGKILL'),
    waitUntilReady: () =>
      vi.waitFor(
        () => {
          expect(chunks.join('')).toContain('The worker takes work');
        },
        { timeout: 30_000 },
      ),
  };
}

test('claims the database, does the scheduled work and stops cleanly', async () => {
  const worker = startWorker({ TREG_MODE: 'sample' });
  await worker.waitUntilReady();
  expect(await readDataSource(database)).toMatchObject({ mode: 'sample', dataKind: 'sample' });

  const { schedule, workflow } = environment.client;
  await schedule.getHandle('swift-wing-purge').trigger();
  await vi.waitFor(
    async () => {
      const { info } = await schedule.getHandle('swift-wing-purge').describe();
      const run = info.recentActions.at(0)?.action.workflow;
      expect(run).toBeDefined();
      await expect(workflow.getHandle(run?.workflowId ?? '').describe()).resolves.toMatchObject({
        status: { name: 'COMPLETED' },
      });
    },
    { timeout: 20_000, interval: 200 },
  );

  worker.stop();
  expect(await worker.exit).toBe(0);
  expect(worker.readOutput()).toMatch(
    /taskQueues: \[\s+'enrichment',\s+'people-search',\s+'lists',\s+'automations',\s+'audiences',\s+'maintenance'\s+\]/,
  );
});

test('refuses a database with another kind of data, without printing the token', async () => {
  const worker = startWorker({ TREG_TOKEN: 'private-token' });

  expect(await worker.exit).toBe(1);

  expect(worker.readOutput()).toContain(
    'This database holds sample data. Use a new database for live lookups.',
  );
  expect(worker.readOutput()).not.toContain('private-token');
  expect(await readDataSource(database)).toMatchObject({ mode: 'sample' });
});

async function findFreePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  await once(server, 'close');
  return typeof address === 'object' ? (address?.port ?? 0) : 0;
}

test('is ready while it takes work, and not once Postgres is away', async () => {
  const server = createServerOnTcp();
  const upstream = new URL(connectionString);
  const sockets = new Set<Socket>();
  server.on('connection', (socket) => {
    const target = connect(Number(upstream.port), upstream.hostname);
    for (const end of [socket, target]) {
      sockets.add(end.on('error', () => undefined));
    }
    socket.pipe(target).pipe(socket);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const listening = server.address();
  const proxied = new URL(connectionString);
  proxied.hostname = '127.0.0.1';
  proxied.port = String(typeof listening === 'object' ? listening?.port : '');
  const port = await findFreePort();
  const worker = startWorker({ DATABASE_URL: proxied.href, HEALTH_PORT: String(port) });
  const readStatus = async () => (await fetch(`http://127.0.0.1:${String(port)}/ready`)).status;
  await worker.waitUntilReady();
  await vi.waitFor(async () => {
    expect(await readStatus()).toBe(200);
  }, 10_000);

  server.close();
  for (const socket of sockets) {
    socket.destroy();
  }
  await vi.waitFor(
    async () => {
      expect(await readStatus()).toBe(503);
    },
    { timeout: 15_000, interval: 200 },
  );
  worker.stop();
  expect(await worker.exit).toBe(0);
  expect(worker.readOutput()).toContain('This worker is not ready');
});

test('without lookups it still does the other work', async () => {
  const worker = startWorker({});
  await worker.waitUntilReady();
  worker.stop();

  expect(await worker.exit).toBe(0);
  expect(worker.readOutput()).toMatch(
    /taskQueues: \[ 'lists', 'automations', 'audiences', 'maintenance' \]/,
  );
  expect(await readDataSource(database)).toMatchObject({ mode: 'off', dataKind: 'sample' });
});

async function readRequest(message: IncomingMessage, address: string) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(message.headers)) {
    if (typeof value === 'string' && !['connection', 'content-length', 'host'].includes(name)) {
      headers.set(name, value);
    }
  }
  const method = message.method ?? 'GET';
  const body = await buffer(message);
  return new Request(new URL(message.url ?? '/', address), {
    method,
    headers,
    ...(method === 'GET' ? {} : { body }),
  });
}

async function startTregServer(beforeAnswer: () => Promise<void>) {
  const fake = createFakeTreg();
  const email = { value: 'ada@engines.example', status: 'valid', verified: true };
  fake.script('crawl4ai.people.email.find', [
    {
      kind: 'provider',
      status: 200,
      body: { data: { email, name: 'Ada Lovelace' } },
      costMicros: 990,
    },
  ]);
  let address = '';
  const server = createServer((message, response) => {
    void (async () => {
      const answer = await fake.handle(await readRequest(message, address));
      const body = Buffer.from(await answer.arrayBuffer());
      await beforeAnswer();
      response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(body);
    })();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const listening = server.address();
  const port = typeof listening === 'object' ? listening?.port : undefined;
  address = `http://127.0.0.1:${String(port)}`;
  return { address, calls: fake.calls, close: () => server.close() };
}

async function startOneLeadRun(target: typeof database) {
  const workspaceId = await ensureWorkspace(target, {
    clerkOrganizationId: 'org_1',
    monthlyAllowanceMicros: null,
  });
  const lead = ['Ada Lovelace', 'engines.example'];
  const imported = await importLeads(target, {
    workspaceId,
    requestId: randomUUID(),
    destination: { name: 'Leads' },
    fileName: 'leads.csv',
    fileColumns: ['Name', 'Company'],
    targets: [
      { kind: 'field', field: 'name' },
      { kind: 'field', field: 'company' },
    ],
    rows: [{ lineNumber: 2, cells: lead, original: lead, summary: '' }],
    rejections: [],
  });
  if (imported.status !== 'imported') {
    throw new Error(`The import was refused: ${imported.status}`);
  }
  const sheetId = imported.listId;
  const [name, company] = await listLiveColumns(target, sheetId);
  const column = await ensureEnrichmentColumn(target, {
    workspaceId,
    sheetId,
    output: 'work_email',
    inputs: [
      { name: 'name', columnId: name?.id ?? '' },
      { name: 'company', columnId: company?.id ?? '' },
    ],
  });
  if (column.status !== 'added') {
    throw new Error(`The column was not added: ${column.status}`);
  }
  const started = await startColumnRun(target, {
    workspaceId,
    sheetId,
    columnId: column.columnId,
    selection: { kind: 'all' },
    include: { failed: false, notFound: false, found: false, typed: false },
    limitMicros: 100_000,
  });
  if (started.status !== 'started') {
    throw new Error(`The run did not start: ${started.status}`);
  }
  return { workspaceId, sheetId, runId: started.runId };
}

test('pays once and saves one value when it is killed after treg answered', async () => {
  const liveUrl = await createMigratedDatabase();
  const live = createDatabase(liveUrl, console.error);
  const run = await startOneLeadRun(live.database);
  let killOnce: (() => void) | undefined;
  const treg = await startTregServer(async () => {
    killOnce?.();
    killOnce = undefined;
    await Promise.resolve();
  });
  const settings = { DATABASE_URL: liveUrl, TREG_TOKEN: 'sample', TREG_URL: treg.address };
  const first = startWorker(settings);
  await first.waitUntilReady();
  killOnce = first.kill;
  const signalWithStart = createSignaler({ client: environment.client, log: console.error });

  await signalRun(signalWithStart, run);
  await first.exit;
  const second = startWorker(settings);
  await second.waitUntilReady();
  await vi.waitFor(
    async () => {
      expect((await findRun(live.database, run))?.run.status).toBe('finished');
    },
    { timeout: 60_000, interval: 250 },
  );
  second.stop();
  await second.exit;

  const stored = await findRun(live.database, run);
  expect(stored?.run).toMatchObject({ reservedMicros: 0, spentMicros: 990 });
  expect(treg.calls.map(({ costMicros }) => costMicros)).toEqual([990, 0]);
  expect(new Set(treg.calls.map(({ key }) => key)).size).toBe(1);
  const page = await listLeads(live.database, {
    ...run,
    view: { search: '', filters: [], sort: null },
    offset: 0,
    limit: 10,
  });
  expect(page?.leads[0]).toMatchObject({
    values: { '3': 'ada@engines.example' },
    costMicros: 990,
  });
  expect(first.readOutput() + second.readOutput()).not.toMatch(/engines\.example|Ada/);
  treg.close();
  await live.close();
}, 120_000);

test('resumes the runs that wait for us with one command', async () => {
  const url = await createMigratedDatabase();
  const paused = createDatabase(url, console.error);
  const run = await startOneLeadRun(paused.database);
  await beginRun(paused.database, run);
  await changeRunStatus(paused.database, {
    ...run,
    revision: 1,
    from: 'running',
    to: 'paused',
    pauseReason: 'service_unavailable',
  });

  const { stdout } = await promisify(execFile)(
    process.execPath,
    [fileURLToPath(new URL('resume-paused.ts', import.meta.url))],
    {
      env: {
        PATH: process.env['PATH'],
        DATABASE_URL: url,
        TEMPORAL_ADDRESS: environment.address,
      },
    },
  );

  expect(stdout).toContain('{ count: 1 }');
  expect((await findRun(paused.database, run))?.run.status).toBe('starting');
  const handle = environment.client.workflow.getHandle(`enrichment-run-${run.runId}`);
  expect((await handle.describe()).status.name).toBe('RUNNING');
  await paused.close();
});
