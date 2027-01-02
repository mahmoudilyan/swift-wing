import { expect, test, vi } from 'vitest';
import { signalAudienceSyncs } from './signal-audiences.ts';

const targetIds = Array.from({ length: 25 }, (_, index) => String(index));

test('goes on with the others when one workflow refuses a signal', async () => {
  const signalled: string[] = [];
  await signalAudienceSyncs((_, { workflowId }) => {
    signalled.push(workflowId);
    return Promise.resolve(workflowId !== 'audience-sync-3');
  }, targetIds);
  expect(signalled).toHaveLength(25);
});

test('stops when Temporal takes no signal at all', async () => {
  const signal = vi.fn(() => Promise.resolve(false));
  await signalAudienceSyncs(signal, targetIds);
  expect(signal).toHaveBeenCalledTimes(10);
});
