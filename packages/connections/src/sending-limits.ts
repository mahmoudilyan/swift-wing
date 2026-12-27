import type { PlatformError } from './platform-error.ts';

const firstWaitMs = 60_000;
const longestWaitMs = 5 * 60_000;

export function splitIntoBatches<Item>(items: readonly Item[], batchSize: number) {
  return Array.from({ length: Math.ceil(items.length / batchSize) }, (_, index) =>
    items.slice(index * batchSize, (index + 1) * batchSize),
  );
}

export function assertBatchSize(items: readonly unknown[], batchSize: number) {
  if (items.length > batchSize) {
    throw new RangeError(`At most ${batchSize} at a time, got ${items.length}`);
  }
}

export function chooseWaitMs({
  error,
  earlierWaits,
}: {
  error: PlatformError;
  earlierWaits: number;
}) {
  return error.retryAfterMs ?? Math.min(firstWaitMs * 2 ** earlierWaits, longestWaitMs);
}
