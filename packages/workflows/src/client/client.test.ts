import { createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { connectLazily } from './connect-lazily.ts';
import { createSignaler } from './create-signaler.ts';
import { createTemporalPing } from './create-temporal-ping.ts';
import { createWorkerCheck } from './create-worker-check.ts';
import { ensureSchedules } from './ensure-schedules.ts';
import type { Log } from './log.ts';

let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createLocal();
});

afterAll(async () => {
  await environment.teardown();
});

function connect(address = environment.address) {
  return connectLazily({ address, namespace: 'default' });
}

const request = { workflowId: 'lead-index', taskQueue: 'lists', signal: 'look', args: [] };

test('starts a workflow with a signal, and only signals it the second time', async () => {
  const log = vi.fn<Log>();
  const { client, close } = connect();
  const signalWithStart = createSignaler({ client, log });

  expect(await signalWithStart('leadIndex', request)).toBe(true);
  const { runId } = await client.workflow.getHandle(request.workflowId).describe();
  expect(await signalWithStart('leadIndex', request)).toBe(true);

  const again = await client.workflow.getHandle(request.workflowId).describe();
  expect(again).toMatchObject({ runId, type: 'leadIndex', taskQueue: 'lists' });
  expect(log).not.toHaveBeenCalled();
  await close();
});

test('gives up on a server that is not there, or never answers, and says so once', async () => {
  const silent = createServer(() => undefined);
  await new Promise<void>((resolve) => {
    silent.listen(0, '127.0.0.1', resolve);
  });
  const address = silent.address();
  const port = typeof address === 'object' ? address?.port : undefined;
  const addresses = ['127.0.0.1:1', `127.0.0.1:${String(port)}`];

  await Promise.all(
    addresses.map(async (address) => {
      const log = vi.fn<Log>();
      const { client, close } = connect(address);
      const started = Date.now();

      expect(await createSignaler({ client, log })('leadIndex', request)).toBe(false);

      expect(Date.now() - started).toBeLessThan(4000);
      expect(log.mock.calls).toEqual([
        [
          'error',
          'Temporal did not take a signal',
          expect.objectContaining({ workflowId: request.workflowId }),
        ],
      ]);
      await close();
    }),
  );
  silent.close();
});

test('knows whether a worker takes work from a queue, and asks every 10 seconds', async () => {
  const { client, close } = connect();
  let time = 0;
  const isPolled = createWorkerCheck({ client, taskQueue: 'enrichment', now: () => time });
  const isListsPolled = createWorkerCheck({ client, taskQueue: 'lists' });
  expect(await isPolled()).toBe(false);

  const worker = await Worker.create({
    connection: environment.nativeConnection,
    taskQueue: 'enrichment',
    workflowsPath: fileURLToPath(new URL('../workflows.ts', import.meta.url)),
  });
  await worker.runUntil(async () => {
    time = 9999;
    expect(await isPolled()).toBe(false);
    await vi.waitFor(
      async () => {
        time += 10_000;
        expect(await isPolled()).toBe(true);
      },
      { timeout: 20_000, interval: 200 },
    );
    expect(await isListsPolled()).toBe(false);
  });
  await close();
});

test('has no worker while Temporal does not answer', async () => {
  const { client, close } = connect('127.0.0.1:1');

  expect(await createWorkerCheck({ client, taskQueue: 'enrichment' })()).toBe(false);
  await close();
});

test('creates the two schedules once, and leaves a changed one alone', async () => {
  const { client, close } = connect();
  await Promise.all([ensureSchedules(client), ensureSchedules(client)]);
  const purge = client.schedule.getHandle('swift-wing-purge');
  await purge.pause('Paused by hand');

  await ensureSchedules(client);

  expect(await purge.describe()).toMatchObject({
    state: { paused: true },
    action: { workflowType: 'runScheduledJobs', taskQueue: 'maintenance', args: ['purge'] },
    policies: { overlap: 'SKIP' },
  });
  const maintenance = await client.schedule.getHandle('swift-wing-maintenance').describe();
  expect(maintenance).toMatchObject({
    spec: { intervals: [{ every: 60_000 }] },
    action: { workflowId: 'swift-wing-maintenance', args: ['maintenance'] },
  });
  await close();
});

test('says whether Temporal answers for the namespace', async () => {
  const known = connect();
  const missing = connectLazily({ address: environment.address, namespace: 'missing' });
  const away = connect('127.0.0.1:1');

  await expect(createTemporalPing(known.client)()).resolves.toBeUndefined();
  await expect(createTemporalPing(missing.client)()).rejects.toThrow();
  await expect(createTemporalPing(away.client)()).rejects.toThrow();

  await Promise.all([known, missing, away].map(({ close }) => close()));
});

function keepBusy(ms: number) {
  const end = performance.now() + ms;
  while (performance.now() < end);
}

test.each([0, 1000])(
  'closes while a call is still being tried again, after %i ms of other work',
  async (busyMs) => {
    const { client, close } = connect('127.0.0.1:1');
    const answer = createTemporalPing(client)().then(
      () => 'answered',
      () => 'failed',
    );
    await wait(400);
    keepBusy(busyMs);

    await close();

    expect(await Promise.race([answer, wait(3000, 'never ended')])).toBe('failed');
  },
);
