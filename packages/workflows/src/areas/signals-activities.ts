import { lookup } from 'node:dns/promises';
import { createSiteCheck, readUserAgent } from '@swift-wing/connections';
import { purgeSignals, purgeSiteChecks } from '@swift-wing/database';
import { createSampleSiteCheck } from '@swift-wing/enrichment/fake-treg';
import type { CheckSite } from '@swift-wing/shared';
import type { FindHost } from '../signals/check-in-turn.ts';
import { createCheckWebsites } from '../signals/check-websites.ts';
import { createRecordVisits } from '../signals/record-visits.ts';
import type { AreaContext, CreateAreaActivities, Job } from './area-activities.ts';

export type SignalTools = { checkSite?: CheckSite; findHost?: FindHost };

const dayMs = 24 * 60 * 60 * 1000;

async function findAddress(domain: string) {
  try {
    return (await lookup(domain)).address;
  } catch {
    return domain;
  }
}

function openWebsites({ dataSource, environment, now }: AreaContext): Required<SignalTools> {
  return dataSource.mode === 'sample'
    ? { checkSite: createSampleSiteCheck(now), findHost: (domain) => Promise.resolve(domain) }
    : {
        checkSite: createSiteCheck({ now, userAgent: readUserAgent(environment['APP_URL']) }),
        findHost: findAddress,
      };
}

function createPurge({ database, now }: AreaContext): Record<string, Job> {
  const daysAgo = (days: number) => new Date(now().getTime() - days * dayMs);
  return {
    async purgeSignals() {
      await purgeSignals(database, { deletedBefore: daysAgo(30), hitsBefore: daysAgo(365) });
    },
    async purgeSiteChecks() {
      await purgeSiteChecks(database, { checksBefore: daysAgo(30), changesBefore: daysAgo(90) });
    },
  };
}

export function createSignalsArea(tools: SignalTools = {}): CreateAreaActivities {
  return (context) => ({
    maintenance: {
      recordVisits: createRecordVisits(context),
      checkWebsites: createCheckWebsites({ ...context, ...openWebsites(context), ...tools }),
    },
    purge: createPurge(context),
  });
}
