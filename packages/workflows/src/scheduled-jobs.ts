import { ApplicationFailure, proxyActivities } from '@temporalio/workflow';
import type { ActivityOptions } from '@temporalio/workflow';

export type JobKind = 'maintenance' | 'purge';

export type JobListActivities = { listJobs: (kind: JobKind) => Promise<string[]> };

const jobOptions: Record<JobKind, ActivityOptions> = {
  maintenance: { startToCloseTimeout: '1 minute', retry: { maximumAttempts: 1 } },
  purge: { startToCloseTimeout: '1 hour', retry: { maximumAttempts: 3 } },
};

const { listJobs } = proxyActivities<JobListActivities>({ startToCloseTimeout: '30 seconds' });

export async function runScheduledJobs(kind: JobKind): Promise<void> {
  const jobs = proxyActivities<Record<string, () => Promise<void>>>(jobOptions[kind]);
  const names = await listJobs(kind);
  const results = await Promise.allSettled(
    names.map(async (name) => {
      await jobs[name]?.();
    }),
  );
  const failed = names.filter((_, index) => results[index]?.status === 'rejected');
  if (failed.length > 0) {
    throw ApplicationFailure.nonRetryable(`These jobs failed: ${failed.join(', ')}`, 'JobsFailed');
  }
}
