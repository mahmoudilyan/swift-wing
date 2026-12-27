import { runWaterfall } from '@swift-wing/enrichment';
import type { WaterfallResult } from '@swift-wing/enrichment';
import { proxyActivities } from '@temporalio/workflow';
import type { EnrichmentActivities } from './enrichment-activities.ts';

export {
  audienceRemove,
  audienceResult,
  audienceSync,
  connectionClose,
} from './audiences/audience-workflows.ts';
export { runScheduledJobs } from './scheduled-jobs.ts';

export type EnrichmentWaterfallInput = {
  domain: string;
  providerIds: string[];
};

const { lookupProvider } = proxyActivities<EnrichmentActivities>({
  startToCloseTimeout: '30 seconds',
  retry: { maximumAttempts: 3 },
});

export async function enrichmentWaterfall({
  domain,
  providerIds,
}: EnrichmentWaterfallInput): Promise<WaterfallResult<string>> {
  return runWaterfall(providerIds, (providerId) => lookupProvider({ providerId, domain }));
}
