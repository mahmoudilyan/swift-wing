import { createSiteCheck, readUserAgent } from '@swift-wing/connections';
import type { DataSourceMode } from '@swift-wing/enrichment';
import { createSampleSiteCheck } from '@swift-wing/enrichment/fake-treg';
import type { CheckSite } from '@swift-wing/shared';

export function createCheckSite(mode: DataSourceMode, environment: NodeJS.ProcessEnv): CheckSite {
  const now = () => new Date();
  return mode === 'sample'
    ? createSampleSiteCheck(now)
    : createSiteCheck({ userAgent: readUserAgent(environment['APP_URL']), now });
}
