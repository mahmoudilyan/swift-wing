import {
  continueAsNew,
  defineSignal,
  proxyActivities,
  setHandler,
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
    try {
      isDone = (await addPeoplePage(buildId)).isDone;
    } catch {
      await stopBuild(buildId);
      isDone = true;
    }
    if (!isDone && workflowInfo().continueAsNewSuggested) {
      await continueAsNew<typeof listBuild>(buildId);
    }
  }
}
