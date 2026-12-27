import type { AreaContext, DataSource } from '../areas/area-activities.ts';

export type LookupContext = Pick<AreaContext, 'database' | 'log' | 'now'> & {
  source: Exclude<DataSource, { mode: 'off' }>;
};
