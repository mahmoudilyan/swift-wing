import { indexLeadChanges } from '@swift-wing/database';
import { heartbeat } from '@temporalio/activity';
import type { AreaContext } from './areas/area-activities.ts';

export function createLeadIndexActivities({ database }: Pick<AreaContext, 'database'>) {
  return {
    indexLeads: () =>
      indexLeadChanges(database, {
        onProgress: () => {
          heartbeat();
        },
      }),
  };
}

export type LeadIndexActivities = ReturnType<typeof createLeadIndexActivities>;
