import { createSiteCheck, readUserAgent } from '@swift-wing/connections';
import { createSitePace } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import type { DataSourceMode } from '@swift-wing/enrichment';
import { createSampleSiteCheck } from '@swift-wing/enrichment/fake-treg';
import { parseEnvironment, storePaceSchema } from '@swift-wing/shared';
import type { CheckSite } from '@swift-wing/shared';
import { shareSiteChecks } from '@swift-wing/workflows';

export function createCheckSite(
  mode: DataSourceMode,
  { database, environment }: { database: Database; environment: NodeJS.ProcessEnv },
): CheckSite {
  const now = () => new Date();
  const { STORE_PACE_SECONDS } = parseEnvironment(storePaceSchema, environment);
  const pace = createSitePace(database, { storeMs: STORE_PACE_SECONDS * 1000 });
  const checkSite =
    mode === 'sample'
      ? createSampleSiteCheck(now, pace)
      : createSiteCheck({ userAgent: readUserAgent(environment['APP_URL']), now, pace });
  return shareSiteChecks({ checkSite, database, now });
}
