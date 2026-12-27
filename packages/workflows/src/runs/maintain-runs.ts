import { listRunsToSignal, resumeRunsWithCredits } from '@swift-wing/database';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { signalRun } from '../client/signal-run.ts';

const batchSize = 10;

export function createRunSignals({ database, now, signalWithStart }: AreaContext): Job {
  return async () => {
    const [resumed] = await Promise.allSettled([resumeRunsWithCredits(database, { at: now() })]);
    const waiting = await listRunsToSignal(database);
    for (let start = 0; start < waiting.length; start += batchSize) {
      await Promise.all(
        waiting
          .slice(start, start + batchSize)
          .map((reference) => signalRun(signalWithStart, reference)),
      );
    }
    if (resumed.status === 'rejected') {
      throw resumed.reason;
    }
  };
}
