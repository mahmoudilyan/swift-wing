import { createSiteCheck, readUserAgent } from '@swift-wing/connections';
import type { DataSourceMode } from '@swift-wing/enrichment';
import { createSampleSiteCheck } from '@swift-wing/enrichment/fake-treg';
import type { CheckSite } from '@swift-wing/shared';
import { shareSiteChecks } from '@swift-wing/workflows';
import { createPace } from './create-pace.ts';
import type { PaceContext } from './create-pace.ts';

export function createCheckSite(mode: DataSourceMode, context: PaceContext): CheckSite {
  const now = () => new Date();
  const { database, environment } = context;
  const pace = createPace(context);
  const checkSite =
    mode === 'sample'
      ? createSampleSiteCheck(now, pace)
      : createSiteCheck({ userAgent: readUserAgent(environment['APP_URL']), now, pace });
  return shareSiteChecks({ checkSite, database, now });
}
