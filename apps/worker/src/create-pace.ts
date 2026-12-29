import { createSitePace } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { parseEnvironment, storePaceSchema } from '@swift-wing/shared';
import type { SitePace } from '@swift-wing/shared';

export type PaceContext = { database: Database; environment: NodeJS.ProcessEnv };

export function createPace({ database, environment }: PaceContext): SitePace {
  const { STORE_PACE_SECONDS } = parseEnvironment(storePaceSchema, environment);
  return createSitePace(database, { storeMs: STORE_PACE_SECONDS * 1000 });
}
