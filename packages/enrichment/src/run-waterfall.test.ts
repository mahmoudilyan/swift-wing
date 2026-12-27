import { expect, test, vi } from 'vitest';
import { runWaterfall } from './run-waterfall.ts';

test('stops at the first provider that returns a value', async () => {
  const lookup = vi.fn((providerId: string) =>
    Promise.resolve(providerId === 'second' ? 'ada@example.com' : null),
  );

  await expect(runWaterfall(['first', 'second', 'third'], lookup)).resolves.toEqual({
    status: 'matched',
    providerId: 'second',
    value: 'ada@example.com',
    attemptedProviderIds: ['first', 'second'],
  });
  expect(lookup).toHaveBeenCalledTimes(2);
});

test('reports every attempted provider when none match', async () => {
  await expect(runWaterfall(['first', 'second'], () => Promise.resolve(null))).resolves.toEqual({
    status: 'exhausted',
    attemptedProviderIds: ['first', 'second'],
  });
});

test('propagates a provider failure', async () => {
  await expect(
    runWaterfall(['first'], () => Promise.reject(new Error('rate limited'))),
  ).rejects.toThrow('rate limited');
});
