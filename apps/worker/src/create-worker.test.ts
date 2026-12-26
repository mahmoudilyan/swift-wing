import { enrichmentTaskQueue } from '@swift-wing/workflows';
import type { enrichmentWaterfall } from '@swift-wing/workflows/workflows';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createWorker } from './create-worker.ts';

let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

test('runs the enrichment workflow with the registered providers', async () => {
  const worker = await createWorker({
    connection: environment.nativeConnection,
    namespace: 'default',
    providers: new Map([['directory', (domain) => Promise.resolve(`hello@${domain}`)]]),
  });

  const result = await worker.runUntil(
    environment.client.workflow.execute<typeof enrichmentWaterfall>('enrichmentWaterfall', {
      args: [{ domain: 'example.com', providerIds: ['directory'] }],
      taskQueue: enrichmentTaskQueue,
      workflowId: 'registered-providers',
    }),
  );

  expect(result).toMatchObject({ status: 'matched', value: 'hello@example.com' });
});
