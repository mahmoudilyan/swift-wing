import { fileURLToPath } from 'node:url';
import { claimDataSource, createDatabase, migrateDatabase } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { offlineTemporal } from '../tests/offline-temporal.ts';
import { clerk } from '../tests/session-tokens.ts';
import { buildServer } from './build-server.ts';
import { connectToTemporal } from './connect-to-temporal.ts';

const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
const log = vi.fn();
const at = new Date('2026-12-15T12:00:00Z');
const signal = { workflowId: 'lead-index', taskQueue: 'lists', signal: 'look', args: [] };
let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createLocal();
});

afterAll(async () => {
  await environment.teardown();
  await close();
});

test('without Temporal nothing is available and nothing throws', async () => {
  await claimDataSource(database, { mode: 'sample', at });
  const temporal = connectToTemporal(offlineTemporal, { database, log });

  expect(await temporal.isEnrichmentAvailable()).toBe(false);
  expect(await temporal.signalWithStart('leadIndex', signal)).toBe(false);

  expect(log).toHaveBeenCalledTimes(1);
  await temporal.close();
});

test('enrichment needs a data source and a worker that takes the work', async () => {
  await claimDataSource(database, { mode: 'off', at });
  const connect = () =>
    connectToTemporal({ address: environment.address, namespace: 'default' }, { database, log });
  const beforeWorker = connect();
  const worker = await Worker.create({
    connection: environment.nativeConnection,
    taskQueue: 'enrichment',
    workflowsPath: fileURLToPath(import.meta.resolve('@swift-wing/workflows/workflows')),
  });

  await claimDataSource(database, { mode: 'sample', at });
  expect(await beforeWorker.isEnrichmentAvailable()).toBe(false);
  await beforeWorker.close();
  await worker.runUntil(async () => {
    await vi.waitFor(
      async () => {
        const temporal = connect();
        const isAvailable = await temporal.isEnrichmentAvailable();
        await temporal.close();
        expect(isAvailable).toBe(true);
      },
      { timeout: 20_000, interval: 200 },
    );
    await claimDataSource(database, { mode: 'off', at });
    const temporal = connect();
    expect(await temporal.isEnrichmentAvailable()).toBe(false);
    expect(await temporal.signalWithStart('leadIndex', signal)).toBe(true);
    await temporal.close();
  });
});

test('the API is ready with Postgres and Temporal, and not without one of them', async () => {
  const running = { address: environment.address, namespace: 'default' };
  const away = createDatabase('postgres://127.0.0.1:1/unused', console.error);
  const statuses = await Promise.all(
    [
      { database, temporal: running },
      { database, temporal: offlineTemporal },
      { database: away.database, temporal: running },
    ].map(async (options) => {
      const server = buildServer({
        ...options,
        clerk,
        findOrganizationName: (organizationId) => Promise.resolve(organizationId),
        monthlyAllowanceMicros: null,
      });
      const { statusCode } = await server.inject({ method: 'GET', url: '/ready' });
      await server.close();
      return statusCode;
    }),
  );
  await away.close();

  expect(statuses).toEqual([200, 503, 503]);
});
