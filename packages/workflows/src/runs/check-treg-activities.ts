import { sumLookupCosts, sumSearchCosts, sumSourceCosts } from '@swift-wing/database';
import { lookupEndpointIds } from '@swift-wing/enrichment';
import {
  findPriceProblems,
  findSpendDifferences,
  signalChecksTag,
  toolCompaniesId,
  toolNamesId,
} from '@swift-wing/enrichment/treg';
import type { Job } from '../areas/area-activities.ts';
import type { LookupContext } from './lookup-context.ts';

type TregContext = Omit<LookupContext, 'checkSite'>;

const dayMs = 24 * 60 * 60 * 1000;
const checkedEndpointIds = [
  ...lookupEndpointIds,
  'dropleads.people.search',
  'dropleads.people.search.count',
  toolNamesId,
  toolCompaniesId,
];

export function createSpendCheck({ database, log, now, source }: TregContext): Job {
  return async () => {
    const to = new Date(Math.floor(now().getTime() / dayMs) * dayMs);
    const from = new Date(to.getTime() - dayMs);
    const day = from.toISOString().slice(0, 10);
    const report = await source.treg.readSpendByWorkspace(day);
    if (report === null) {
      log('warn', 'The spending at treg could not be read', { day });
      return;
    }
    const [lookups, searches, checkMicros] = await Promise.all([
      sumLookupCosts(database, { from, to }),
      sumSearchCosts(database, { from, to }),
      sumSourceCosts(database, { from, to }),
    ]);
    const recorded = new Map([[signalChecksTag, checkMicros]]);
    for (const { micros, workspaceId } of [...lookups, ...searches]) {
      recorded.set(workspaceId, (recorded.get(workspaceId) ?? 0) + micros);
    }
    const differences = findSpendDifferences(report, recorded);
    for (const difference of differences) {
      log('error', 'treg and the database disagree about spending', { day, ...difference });
    }
    if (report.untaggedMicros > 0) {
      log('error', 'treg has spending without a workspace', {
        day,
        untaggedMicros: report.untaggedMicros,
      });
    }
  };
}

export function createPriceCheck({ log, source }: TregContext): Job {
  return async () => {
    for (const endpointId of checkedEndpointIds) {
      const reading = await source.treg.readPrice(endpointId);
      if (reading.kind === 'unreadable') {
        log('warn', 'The price of an endpoint is unreadable', { endpointId });
        continue;
      }
      const problems = findPriceProblems(endpointId, reading);
      if (problems.length > 0) {
        const { priceMicros } = reading;
        log('error', 'An endpoint has changed at treg', { endpointId, priceMicros, problems });
      }
    }
  };
}
