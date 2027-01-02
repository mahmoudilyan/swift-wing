import { setTimeout as wait } from 'node:timers/promises';
import { defaultGrpcRetryOptions, makeGrpcRetryInterceptor } from '@temporalio/client';

const marginMs = 50;

type Retries = {
  interceptor: ReturnType<typeof makeGrpcRetryInterceptor>;
  stop: () => Promise<void>;
};

export function createRetries(): Retries {
  const { delayFunction, retryableDecider } = defaultGrpcRetryOptions();
  let isStopped = false;
  let lastRetryAt = 0;

  return {
    interceptor: makeGrpcRetryInterceptor({
      delayFunction: (attempt, status) => {
        const delayMs = delayFunction(attempt, status);
        lastRetryAt = Math.max(lastRetryAt, performance.now() + delayMs);
        return delayMs;
      },
      retryableDecider: (attempt, status) => !isStopped && retryableDecider(attempt, status),
    }),
    stop: async () => {
      isStopped = true;
      const leftMs = lastRetryAt + marginMs - performance.now();
      if (leftMs > 0) {
        await wait(leftMs);
      }
    },
  };
}
