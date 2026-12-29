import { createCareersReader, readUserAgent } from '@swift-wing/connections';
import type { DataSourceMode } from '@swift-wing/enrichment';
import { createSampleCareersReader } from '@swift-wing/enrichment/fake-treg';
import type { ReadCareers } from '@swift-wing/shared';
import { createPace } from './create-pace.ts';
import type { PaceContext } from './create-pace.ts';

export function createReadCareers(mode: DataSourceMode, context: PaceContext): ReadCareers {
  const now = () => new Date();
  const userAgent = readUserAgent(context.environment['APP_URL']);
  return mode === 'sample'
    ? createSampleCareersReader(now)
    : createCareersReader({ userAgent, now, pace: createPace(context) });
}
