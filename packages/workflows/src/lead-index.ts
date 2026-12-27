import {
  continueAsNew,
  defineSignal,
  proxyActivities,
  setHandler,
  workflowInfo,
} from '@temporalio/workflow';
import type { LeadIndexActivities } from './lead-index-activities.ts';

const { indexLeads } = proxyActivities<LeadIndexActivities>({
  startToCloseTimeout: '10 minutes',
  heartbeatTimeout: '1 minute',
  retry: { maximumInterval: '30 seconds', maximumAttempts: 10 },
});

export async function leadIndex(): Promise<void> {
  const work = { isAsked: true };
  setHandler(defineSignal('look'), () => {
    work.isAsked = true;
  });
  while (work.isAsked) {
    work.isAsked = false;
    const { hasMore } = await indexLeads();
    work.isAsked ||= hasMore;
    if (work.isAsked && workflowInfo().continueAsNewSuggested) {
      await continueAsNew<typeof leadIndex>();
    }
  }
}
