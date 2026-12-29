import {
  purgeCareersPages,
  purgeFunding,
  purgeMeetingMessages,
  purgeSignals,
  purgeSiteChecks,
  purgeSiteNetworks,
  purgeSourceCalls,
  recordMeetingHits,
  recordVisitHits,
} from '@swift-wing/database';
import { createCheckCareersPages } from '../signals/check-careers-pages.ts';
import { createCheckFundingNews } from '../signals/check-funding-news.ts';
import { createCheckJobPosts } from '../signals/check-job-posts.ts';
import { createCheckWebsites } from '../signals/check-websites.ts';
import { createConfirmFunding } from '../signals/confirm-funding.ts';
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
    async purgeCareersPages() {
      await purgeCareersPages(database, { pagesBefore: daysAgo(30), postsBefore: daysAgo(90) });
    },
    async purgeFunding() {
      await purgeFunding(database, { companiesBefore: daysAgo(30), newsBefore: daysAgo(120) });
    },
  };
}

function createSourceJobs({ dataSource, ...context }: AreaContext): Record<string, Job> {
  if (dataSource.mode === 'off') {
    return {};
  }
  const { treg } = dataSource;
  return {
    checkJobPosts: createCheckJobPosts({ ...context, treg }),
    checkCareersPages: createCheckCareersPages({ ...context, treg }),
    checkFundingNews: createCheckFundingNews({ ...context, treg }),
    confirmFunding: createConfirmFunding({ ...context, treg }),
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
      ...createSourceJobs(context),
    },
    purge: createPurge(context),
  };
}
