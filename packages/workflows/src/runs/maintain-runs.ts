import {
  listRunsToSignal,
  resumeRunsWithCredits,
  retryServicePausedRuns,
} from '@swift-wing/database';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { signalRun } from '../client/signal-run.ts';
import type { RunInput } from './run-steps.ts';

const batchSize = 10;

async function signalAll(
  signalWithStart: AreaContext['signalWithStart'],
  waiting: readonly RunInput[],
) {
  for (let start = 0; start < waiting.length; start += batchSize) {
    await Promise.all(
      waiting
        .slice(start, start + batchSize)
        .map((reference) => signalRun(signalWithStart, reference)),
    );
  }
}

export function createRunSignals({ database, now, signalWithStart }: AreaContext): Job {
  return async () => {
    const [resumed] = await Promise.allSettled([resumeRunsWithCredits(database, { at: now() })]);
    await signalAll(signalWithStart, await listRunsToSignal(database));
    if (resumed.status === 'rejected') {
      throw resumed.reason;
    }
  };
}

export function createPausedRunRetries({ database, log, now, signalWithStart }: AreaContext): Job {
  return async () => {
    const resumed = await retryServicePausedRuns(database, { at: now() });
    if (resumed.length > 0) {
      await signalAll(signalWithStart, resumed);
      log('info', 'Trying runs again that are paused because of us', { count: resumed.length });
    }
  };
}
