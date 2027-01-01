import { createPriceCheck, createSpendCheck } from '../runs/check-treg-activities.ts';
import { createEnrichmentRunActivities } from '../runs/enrichment-run-activities.ts';
import { createPausedRunRetries, createRunSignals } from '../runs/maintain-runs.ts';
import type { AreaActivities, AreaContext } from './area-activities.ts';

export function createRunsActivities(context: AreaContext): AreaActivities {
  const { checkSite, dataSource, database, log, now } = context;
  const maintenance = { signalRuns: createRunSignals(context) };
  if (dataSource.mode === 'off') {
    return { maintenance };
  }
  const lookupContext = { checkSite, database, log, now, source: dataSource };
  return {
    activities: { enrichment: createEnrichmentRunActivities(lookupContext) },
    maintenance: { ...maintenance, retryPausedRuns: createPausedRunRetries(context) },
    ...(dataSource.mode === 'live'
      ? {
          purge: {
            checkTregSpend: createSpendCheck(lookupContext),
            checkTregPrices: createPriceCheck(lookupContext),
          },
        }
      : {}),
  };
}
