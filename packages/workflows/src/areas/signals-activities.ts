import {
  purgeMeetingMessages,
  purgeSignals,
  purgeSiteChecks,
  purgeSiteNetworks,
  purgeSourceCalls,
  recordMeetingHits,
  recordVisitHits,
} from '@swift-wing/database';
import { createCheckWebsites } from '../signals/check-websites.ts';
import { createKeepCalendly } from '../signals/keep-calendly.ts';
import { createLeaveOutCustomers } from '../signals/leave-out-customers.ts';
import { createReadMissedMeetings } from '../signals/read-missed-meetings.ts';
import { createRecordHits } from '../signals/record-hits.ts';
import type { AreaActivities, AreaContext, Job } from './area-activities.ts';
import { createAudienceTools } from './audiences-activities.ts';

const dayMs = 24 * 60 * 60 * 1000;

function createPurge({ database, now }: AreaContext): Record<string, Job> {
  const daysAgo = (days: number) => new Date(now().getTime() - days * dayMs);
  return {
    async purgeSignals() {
      await purgeSignals(database, { deletedBefore: daysAgo(30), hitsBefore: daysAgo(365) });
      await purgeSourceCalls(database, { before: daysAgo(90) });
    },
    async purgeMeetingMessages() {
      await purgeMeetingMessages(database, { handledBefore: daysAgo(60) });
    },
    async purgeSiteChecks() {
      await purgeSiteChecks(database, { checksBefore: daysAgo(30), changesBefore: daysAgo(90) });
      await purgeSiteNetworks(database, { before: daysAgo(30) });
    },
  };
}

export function createSignalsActivities(context: AreaContext): AreaActivities {
  const tools = createAudienceTools(context);
  return {
    maintenance: {
      recordVisits: createRecordHits(context, {
        recordHits: recordVisitHits,
        failure: 'A visit could not be turned into a signal',
      }),
      recordMeetings: createRecordHits(context, {
        recordHits: recordMeetingHits,
        failure: 'A meeting could not be turned into a signal',
      }),
      keepCalendly: createKeepCalendly(tools),
      readMissedMeetings: createReadMissedMeetings(tools),
      leaveOutCustomers: createLeaveOutCustomers(tools),
      checkWebsites: createCheckWebsites(context),
    },
    purge: createPurge(context),
  };
}
