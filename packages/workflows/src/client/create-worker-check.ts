import type { Client } from '@temporalio/client';
import type { TaskQueue } from '../task-queues.ts';

const limitMs = 2000;
const cacheMs = 10_000;
const longestPollMs = 120_000;

export function createWorkerCheck({
  client,
  taskQueue,
  now = Date.now,
}: {
  client: Client;
  taskQueue: TaskQueue;
  now?: () => number;
}): () => Promise<boolean> {
  let last: { at: number; answer: Promise<boolean> } | undefined;

  async function ask() {
    try {
      const { pollers } = await client.withDeadline(Date.now() + limitMs, () =>
        client.workflowService.describeTaskQueue({
          namespace: client.options.namespace,
          taskQueue: { name: taskQueue },
        }),
      );
      return pollers.some(
        ({ lastAccessTime }) =>
          Number(lastAccessTime?.seconds ?? 0) * 1000 > Date.now() - longestPollMs,
      );
    } catch {
      return false;
    }
  }

  return () => {
    if (last === undefined || now() - last.at >= cacheMs) {
      last = { at: now(), answer: ask() };
    }
    return last.answer;
  };
}
