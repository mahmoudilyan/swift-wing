import { purgeCollectCounters, purgeSites, purgeVisits } from '@swift-wing/database';
import type { AreaActivities, AreaContext } from './area-activities.ts';

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;

export function createSitesActivities({ database, now }: AreaContext): AreaActivities {
  const ago = (ms: number) => new Date(now().getTime() - ms);
  return {
    purge: {
      async purgeVisits() {
        await purgeVisits(database, {
          visitsBefore: ago(90 * dayMs),
          unnamedBefore: ago(30 * dayMs),
        });
      },
      async purgeCollectCounters() {
        await purgeCollectCounters(database, {
          minutesBefore: ago(hourMs),
          monthsBefore: ago(62 * dayMs),
        });
      },
      async purgeSites() {
        await purgeSites(database, { before: now() });
      },
    },
  };
}
