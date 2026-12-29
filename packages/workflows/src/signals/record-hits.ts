import { hideRowValues } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { AreaContext, Job } from '../areas/area-activities.ts';
import { nudgeAutomations } from '../automations/signal-automations.ts';

type RecordHits = (
  database: Database,
  input: { at: Date; limit: number },
) => Promise<{ taken: number; started: number; errors: unknown[] }>;

const itemsAtOnce = 20;
const budgetMs = 40_000;

export function createRecordHits(
  { database, log, now, signalWithStart }: AreaContext,
  { recordHits, failure }: { recordHits: RecordHits; failure: string },
): Job {
  async function recordAll() {
    const endsAt = Date.now() + budgetMs;
    let started = 0;
    while (Date.now() < endsAt) {
      const { errors, ...recorded } = await recordHits(database, {
        at: now(),
        limit: itemsAtOnce,
      });
      started += recorded.started;
      for (const error of errors) {
        log('error', failure, { reason: hideRowValues(error) });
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
