import { fileURLToPath } from 'node:url';
import type { DataSourceMode } from '@swift-wing/enrichment';
import { taskQueues } from '@swift-wing/workflows';
import type { QueueActivities, TaskQueue } from '@swift-wing/workflows';
import { bundleWorkflowCode, Worker } from '@temporalio/worker';
import type { NativeConnection, WorkerOptions } from '@temporalio/worker';
import { hideActivityValues } from './hide-activity-values.ts';

type CreateWorkersOptions = {
  activities: QueueActivities;
  connection: NativeConnection;
  mode: DataSourceMode;
  namespace: string;
};

const lookupQueues: readonly TaskQueue[] = ['enrichment', 'people-search'];

const queueOptions: Partial<Record<TaskQueue, Partial<WorkerOptions>>> = {
  audiences: { maxTaskQueueActivitiesPerSecond: 4 },
};

export async function createWorkers({
  activities,
  connection,
  mode,
  namespace,
}: CreateWorkersOptions) {
  const workflowBundle = await bundleWorkflowCode({
    workflowsPath: fileURLToPath(import.meta.resolve('@swift-wing/workflows/workflows')),
  });
  const queues = taskQueues.filter(
    (taskQueue) =>
      Object.keys(activities[taskQueue]).length > 0 &&
      !(mode === 'off' && lookupQueues.includes(taskQueue)),
  );
  return Promise.all(
    queues.map((taskQueue) =>
      Worker.create({
        connection,
        namespace,
        taskQueue,
        workflowBundle,
        activities: activities[taskQueue],
        interceptors: { activity: [hideActivityValues] },
        shutdownGraceTime: '30 seconds',
        ...queueOptions[taskQueue],
      }),
    ),
  );
}

export async function runWorkers(workers: readonly Worker[]) {
  const runs = workers.map((worker) => worker.run());
  try {
    await Promise.all(runs);
  } catch (error) {
    for (const worker of workers.filter((candidate) => candidate.getState() === 'RUNNING')) {
      worker.shutdown();
    }
    await Promise.allSettled(runs);
    throw error;
  }
}
