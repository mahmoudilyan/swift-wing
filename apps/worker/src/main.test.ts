import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createDatabase, migrateDatabase, readDataSource } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';

const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
await migrateDatabase(connectionString);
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
    /taskQueues: \[ 'enrichment', 'people-search', 'lists', 'maintenance' \]/,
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

test('without lookups it still does the other work', async () => {
  const worker = startWorker({});
  await worker.waitUntilReady();
  worker.stop();

  expect(await worker.exit).toBe(0);
  expect(worker.readOutput()).toMatch(/taskQueues: \[ 'lists', 'maintenance' \]/);
  expect(await readDataSource(database)).toMatchObject({ mode: 'off', dataKind: 'sample' });
});
