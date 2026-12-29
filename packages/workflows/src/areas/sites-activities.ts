import { purgeCollectCounters, purgeSites, purgeVisits } from '@swift-wing/database';
import type { AreaActivities, AreaContext } from './area-activities.ts';

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

export function createSitesActivities({ database, now }: AreaContext): AreaActivities {
  const ago = (ms: number) => new Date(now().getTime() - ms);
  return {
    maintenance: {
      async purgeCollectCounters() {
        await purgeCollectCounters(database, {
          minutesBefore: ago(10 * minuteMs),
          monthsBefore: ago(62 * dayMs),
        });
      },
    },
    purge: {
      async purgeVisits() {
        await purgeVisits(database, {
          visitsBefore: ago(90 * dayMs),
          unnamedBefore: ago(30 * dayMs),
        });
      },
      async purgeSites() {
        await purgeSites(database, { before: now() });
      },
    },
  };
}
