import {
  createDirectory,
  createMailer,
  createStripe,
  readWorkerBillingSettings,
  syncStaleBilling,
} from '@swift-wing/billing';
import type { StripeServer, SyncContext, WorkerBillingSettings } from '@swift-wing/billing';
import { deleteFinishedStripeEvents, resumeRunsWithCredits } from '@swift-wing/database';
import { processStripeEvents } from '../billing/process-stripe-events.ts';
import { purgeDeletedWorkspaces } from '../billing/purge-deleted-workspaces.ts';
import { recordLowCredits } from '../billing/record-low-credits.ts';
import { sendNotices } from '../billing/send-notices.ts';
import type { AreaContext, CreateAreaActivities, Job } from './area-activities.ts';
import { workspaceCleaners } from './workspace-cleaners.ts';

export type BillingTools = {
  cleaners?: typeof workspaceCleaners;
  openDirectory?: typeof createDirectory;
  openMailer?: typeof createMailer;
  stripeServer?: StripeServer;
};

const accountsPerMinute = 10;
const daysToKeepEvents = 90;
const noPlans = { plans: [], creditPriceWithoutPlanId: null };

function connectStripe(
  { database, log, now }: AreaContext,
  { billing }: WorkerBillingSettings,
  stripeServer: StripeServer | undefined,
): SyncContext | null {
  if (billing === null) {
    return null;
  }
  const { plans, secretKey } = billing;
  return {
    database,
    log,
    now,
    onCreditsAdded: async (workspaceId) => {
      await resumeRunsWithCredits(database, { at: now(), workspaceId });
    },
    plans,
    stripe: createStripe(secretKey, stripeServer),
  };
}

function listStripeJobs(billing: SyncContext | null): Record<string, Job> {
  return billing === null
    ? {}
    : {
        processStripeEvents: () => processStripeEvents(billing),
        syncStaleBilling: () => syncStaleBilling(billing, { limit: accountsPerMinute }),
      };
}

export function createBillingArea({
  cleaners = workspaceCleaners,
  openDirectory = createDirectory,
  openMailer = createMailer,
  stripeServer,
}: BillingTools = {}): CreateAreaActivities {
  return (context) => {
    const { database, environment, now } = context;
    const settings = readWorkerBillingSettings(environment);
    const { clerkSecretKey, email } = settings;
    const billing = connectStripe(context, settings, stripeServer);
    const directory =
      clerkSecretKey === undefined ? null : openDirectory({ secretKey: clerkSecretKey });
    const post =
      email === null || directory === null
        ? null
        : { appUrl: email.appUrl, directory, mailer: openMailer(email) };
    return {
      maintenance: {
        ...listStripeJobs(billing),
        sendNotices: async () => {
          if (post !== null) {
            await recordLowCredits(context, billing?.plans ?? noPlans);
          }
          await sendNotices(context, post);
        },
      },
      purge: {
        deleteOldStripeEvents: async () => {
          const processedBefore = new Date(now());
          processedBefore.setUTCDate(processedBefore.getUTCDate() - daysToKeepEvents);
          await deleteFinishedStripeEvents(database, { processedBefore });
        },
        purgeDeletedWorkspaces: () =>
          purgeDeletedWorkspaces(context, { billing, cleaners, directory }),
      },
    };
  };
}
