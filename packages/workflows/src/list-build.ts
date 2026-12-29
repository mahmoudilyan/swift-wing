import {
  continueAsNew,
  defineSignal,
  proxyActivities,
  setHandler,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import type { ListBuildActivities } from './list-build-activities.ts';

const { addPeoplePage } = proxyActivities<ListBuildActivities>({
  startToCloseTimeout: '10 minutes',
  scheduleToCloseTimeout: '24 hours',
  heartbeatTimeout: '3 minutes',
  retry: { initialInterval: '1 second', maximumInterval: '5 minutes' },
});

const { stopBuild } = proxyActivities<ListBuildActivities>({
  startToCloseTimeout: '1 minute',
  retry: { maximumInterval: '5 minutes' },
});

export async function listBuild(buildId: string): Promise<void> {
  setHandler(defineSignal('look'), () => undefined);
  let isDone = false;
  while (!isDone) {
    let waitMs = 0;
    try {
      ({ isDone, waitMs = 0 } = await addPeoplePage(buildId));
    } catch {
      await stopBuild(buildId);
      isDone = true;
    }
    if (!isDone && waitMs > 0) {
      await sleep(waitMs);
    }
    if (!isDone && workflowInfo().continueAsNewSuggested) {
      await continueAsNew<typeof listBuild>(buildId);
    }
  }
}
