import { fileURLToPath } from 'node:url';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { EnrichmentActivities } from './enrichment-activities.ts';
import { enrichmentTaskQueue } from './enrichment-task-queue.ts';
import { enrichmentWaterfall } from './workflows.ts';

let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

async function execute(activities: EnrichmentActivities, workflowId: string) {
  const worker = await Worker.create({
    connection: environment.nativeConnection,
    taskQueue: enrichmentTaskQueue,
    workflowsPath: fileURLToPath(new URL('workflows.ts', import.meta.url)),
    activities,
  });
  return worker.runUntil(
    environment.client.workflow.execute(enrichmentWaterfall, {
      args: [{ domain: 'example.com', providerIds: ['first', 'second'] }],
      taskQueue: enrichmentTaskQueue,
      workflowId,
    }),
  );
}

test('falls through to the next provider', async () => {
  const lookupProvider = vi.fn<EnrichmentActivities['lookupProvider']>(({ providerId }) =>
    Promise.resolve(providerId === 'second' ? 'hello@example.com' : null),
  );

  await expect(execute({ lookupProvider }, 'falls-through')).resolves.toEqual({
    status: 'matched',
    providerId: 'second',
    value: 'hello@example.com',
    attemptedProviderIds: ['first', 'second'],
  });
});

test('retries a provider that fails temporarily', async () => {
  const lookupProvider = vi
    .fn<EnrichmentActivities['lookupProvider']>()
    .mockRejectedValueOnce(new Error('rate limited'))
    .mockResolvedValue('hello@example.com');

  await expect(execute({ lookupProvider }, 'retries')).resolves.toMatchObject({
    providerId: 'first',
  });
  expect(lookupProvider).toHaveBeenCalledTimes(2);
});
