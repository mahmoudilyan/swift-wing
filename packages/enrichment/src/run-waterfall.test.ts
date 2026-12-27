import { expect, test, vi } from 'vitest';
import { runWaterfall } from './run-waterfall.ts';

test('stops at the first step that ends the row', async () => {
  const tryStep = vi.fn((step: number) => Promise.resolve(step === 2 ? 'accepted' : null));

  await expect(runWaterfall([1, 2, 3], tryStep)).resolves.toBe('accepted');
  expect(tryStep.mock.calls).toEqual([[1], [2]]);
});

test('says when no step ended the row', async () => {
  await expect(runWaterfall([1, 2], () => Promise.resolve(null))).resolves.toBeNull();
  await expect(runWaterfall([], () => Promise.resolve('accepted'))).resolves.toBeNull();
});

test('passes a failure on', async () => {
  await expect(runWaterfall([1], () => Promise.reject(new Error('lost')))).rejects.toThrow('lost');
});
