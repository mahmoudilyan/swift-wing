import { fileURLToPath } from 'node:url';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { CreateAreaActivities, Job } from './areas/area-activities.ts';
import { collectActivities } from './areas/collect-activities.ts';
import { createAreaContext } from '../tests/area-context.ts';
import type { JobKind } from './scheduled-jobs.ts';
import { runScheduledJobs } from './workflows.ts';

let environment: TestWorkflowEnvironment;

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment.teardown();
});

async function run(kind: JobKind, areas: readonly CreateAreaActivities[]) {
  const worker = await Worker.create({
    connection: environment.nativeConnection,
    taskQueue: 'maintenance',
    workflowsPath: fileURLToPath(new URL('workflows.ts', import.meta.url)),
    activities: collectActivities(areas, createAreaContext()).maintenance,
  });
  return worker.runUntil(
    environment.client.workflow.execute(runScheduledJobs, {
      args: [kind],
      taskQueue: 'maintenance',
      workflowId: `${kind}-${String(Math.random())}`,
    }),
  );
}

test('runs the jobs of every area, and only those of its own schedule', async () => {
  const jobs = {
    signalRuns: vi.fn<Job>().mockResolvedValue(),
    sendNotices: vi.fn<Job>().mockResolvedValue(),
    purgeLists: vi.fn<Job>().mockResolvedValue(),
  };
  const { purgeLists, sendNotices, signalRuns } = jobs;
  const areas = [
    () => ({ maintenance: { signalRuns }, purge: { purgeLists } }),
    () => ({ maintenance: { sendNotices } }),
  ];

  await run('maintenance', areas);

  expect(Object.values(jobs).map((job) => job.mock.calls.length)).toEqual([1, 1, 0]);
  await run('purge', areas);
  expect(purgeLists).toHaveBeenCalledTimes(1);
});

test('a failing job stops no other, is not repeated within the minute, and is named', async () => {
  const signalRuns = vi.fn<Job>().mockRejectedValue(new Error('Temporal is busy'));
  const sendNotices = vi.fn<Job>().mockResolvedValue();

  await expect(
    run('maintenance', [() => ({ maintenance: { signalRuns, sendNotices } })]),
  ).rejects.toMatchObject({ cause: { message: 'These jobs failed: signalRuns' } });

  expect(signalRuns).toHaveBeenCalledTimes(1);
  expect(sendNotices).toHaveBeenCalledTimes(1);
});

test('tries a daily job three times', async () => {
  const purgeLists = vi
    .fn<Job>()
    .mockRejectedValueOnce(new Error('The connection was lost'))
    .mockRejectedValueOnce(new Error('The connection was lost'))
    .mockResolvedValue();

  await run('purge', [() => ({ purge: { purgeLists } })]);

  expect(purgeLists).toHaveBeenCalledTimes(3);
});

test('has nothing to do without jobs', async () => {
  await expect(run('purge', [])).resolves.toBeUndefined();
});
