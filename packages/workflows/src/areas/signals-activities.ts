import {
  purgeSignals,
  purgeSiteChecks,
  purgeSiteNetworks,
  purgeSourceCalls,
} from '@swift-wing/database';
import { createCheckWebsites } from '../signals/check-websites.ts';
import { createRecordVisits } from '../signals/record-visits.ts';
import type { AreaActivities, AreaContext, Job } from './area-activities.ts';

const dayMs = 24 * 60 * 60 * 1000;

function createPurge({ database, now }: AreaContext): Record<string, Job> {
  const daysAgo = (days: number) => new Date(now().getTime() - days * dayMs);
  return {
    async purgeSignals() {
      await purgeSignals(database, { deletedBefore: daysAgo(30), hitsBefore: daysAgo(365) });
      await purgeSourceCalls(database, { before: daysAgo(90) });
    },
    async purgeSiteChecks() {
      await purgeSiteChecks(database, { checksBefore: daysAgo(30), changesBefore: daysAgo(90) });
      await purgeSiteNetworks(database, { before: daysAgo(30) });
    },
  };
}

export function createSignalsActivities(context: AreaContext): AreaActivities {
  return {
    maintenance: {
      recordVisits: createRecordVisits(context),
      checkWebsites: createCheckWebsites(context),
    },
    purge: createPurge(context),
  };
}
