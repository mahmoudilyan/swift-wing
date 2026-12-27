import { expect, test } from 'vitest';
import { PlatformError } from './platform-error.ts';
import { assertBatchSize, chooseWaitMs, splitIntoBatches } from './sending-limits.ts';

test('splits people into batches', () => {
  const people = Array.from({ length: 50_000 }, (_, index) => index);
  expect(splitIntoBatches(people, 5000)).toHaveLength(10);
  expect(splitIntoBatches(people, 5000).flat()).toEqual(people);
  expect(splitIntoBatches([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  expect(splitIntoBatches([], 2)).toEqual([]);
});

test('refuses a batch that is too large', () => {
  expect(() => {
    assertBatchSize([1, 2, 3], 2);
  }).toThrow('At most 2 at a time, got 3');
});

test('waits as long as the platform says, else a minute that doubles up to five', () => {
  const details = { kind: 'rate_limited', platform: 'meta', operation: 'addPeople' } as const;
  const told = new PlatformError({ ...details, retryAfterMs: 7000 });
  const untold = new PlatformError(details);
  expect(chooseWaitMs({ error: told, earlierWaits: 9 })).toBe(7000);
  expect(
    [0, 1, 2, 3, 50].map((earlierWaits) => chooseWaitMs({ error: untold, earlierWaits })),
  ).toEqual([60_000, 120_000, 240_000, 300_000, 300_000]);
});
