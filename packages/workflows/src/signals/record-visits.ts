import { hideRowValues, recordVisitHits } from '@swift-wing/database';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { nudgeAutomations } from '../automations/signal-automations.ts';

const visitsAtOnce = 20;
const budgetMs = 40_000;

export function createRecordVisits({ database, log, now, signalWithStart }: AreaContext): Job {
  async function recordAll() {
    const endsAt = Date.now() + budgetMs;
    let started = 0;
    while (Date.now() < endsAt) {
      const { errors, ...recorded } = await recordVisitHits(database, {
        at: now(),
        limit: visitsAtOnce,
      });
      started += recorded.started;
      for (const error of errors) {
        log('error', 'A visit could not be turned into a signal', { reason: hideRowValues(error) });
      }
      if (recorded.taken === errors.length) {
        return started;
      }
    }
    return started;
  }

  return async () => {
    if ((await recordAll()) > 0) {
      await nudgeAutomations(signalWithStart);
    }
  };
}
