import { defineSignal, proxyActivities, setHandler } from '@temporalio/workflow';
import type { ToolSearchActivities } from './tool-search-activities.ts';

const { findTools } = proxyActivities<ToolSearchActivities>({
  startToCloseTimeout: '20 seconds',
  scheduleToCloseTimeout: '25 seconds',
  retry: { initialInterval: '1 second', maximumInterval: '5 seconds' },
});

const { failToolSearch } = proxyActivities<ToolSearchActivities>({
  startToCloseTimeout: '10 seconds',
  retry: { maximumAttempts: 5 },
});

export async function toolSearch(text: string, attempt: string): Promise<void> {
  setHandler(defineSignal('look'), () => undefined);
  const search = { text, attempt: Number(attempt) };
  try {
    await findTools(search);
  } catch {
    await failToolSearch(search);
  }
}
