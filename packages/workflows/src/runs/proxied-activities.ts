import { proxyActivities } from '@temporalio/workflow';
import type { LookupActivities, RunRecordActivities } from './enrichment-run-activities.ts';

const lookupOptions = {
  startToCloseTimeout: '120 seconds',
  heartbeatTimeout: '20 seconds',
} as const;

export const recordActivities = proxyActivities<RunRecordActivities>({
  startToCloseTimeout: '30 seconds',
  retry: { maximumInterval: '30 seconds' },
});

export const lookupActivities = proxyActivities<
  Pick<LookupActivities, 'lookupProvider' | 'finishOpenLookups'>
>({ ...lookupOptions, retry: { maximumAttempts: 5 } });

export const optionalActivities = proxyActivities<
  Pick<LookupActivities, 'prepareRow' | 'recoverLookups'>
>({ ...lookupOptions, retry: { maximumAttempts: 3 } });
