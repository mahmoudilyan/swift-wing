import type { AreaContext, DataSource } from '../areas/area-activities.ts';

export type LookupContext = Pick<AreaContext, 'checkSite' | 'database' | 'log' | 'now'> & {
  source: Exclude<DataSource, { mode: 'off' }>;
};
