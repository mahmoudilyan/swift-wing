import {
  answerWaitingHits,
  findHubspotReader,
  hideRowValues,
  listWaitingHits,
  listWaitingWorkspaces,
} from '@swift-wing/database';
import type { HitAnswer, WaitingHit } from '@swift-wing/database';
import type { Job } from '../areas/area-activities.ts';
import { forEachOf, ignorePlatformErrors } from '../audiences/audience-maintenance.ts';
import type { AudienceTools } from '../audiences/audience-tools.ts';
import { nudgeAutomations } from '../automations/signal-automations.ts';
import { findInHubspot, listRecordsOf } from '../hubspot/find-in-hubspot.ts';

const hitsAtOnce = 100;
const budgetMs = 40_000;

async function decideHits(
  { access }: AudienceTools,
  connectionId: string,
  hits: readonly WaitingHit[],
): Promise<HitAnswer[]> {
  const asking = hits.filter(({ isAsking }) => isAsking);
  const records = await findInHubspot(access, { connectionId, people: asking });
  return hits.map(({ hitId, isAsking, signalId, ...keys }) => ({
    ...{ hitId, signalId },
    isCustomer: isAsking ? listRecordsOf(records, keys).some(({ isCustomer }) => isCustomer) : null,
  }));
}

async function answerPage(tools: AudienceTools, workspaceId: string) {
  const { access, database, log } = tools;
  const { platformsSetUp } = access;
  const reader = await findHubspotReader(database, { workspaceId, platformsSetUp });
  const hits = await listWaitingHits(database, {
    ...{ workspaceId, limit: hitsAtOnce },
    skipsAsking: reader.obstacle !== null,
  });
  const answers =
    reader.obstacle === null
      ? await decideHits(tools, reader.connectionId, hits)
      : hits.map(({ hitId, signalId }) => ({ hitId, signalId, isCustomer: null }));
  const at = access.now();
  const { errors, started } = await answerWaitingHits(database, { workspaceId, at, answers });
  for (const error of errors) {
    log('error', 'A waiting signal could not go on', { reason: hideRowValues(error) });
  }
  return { started, hasMore: hits.length === hitsAtOnce && errors.length === 0 };
}

export function createLeaveOutCustomers(tools: AudienceTools): Job {
  const { database, signalWithStart } = tools;
  return async () => {
    const endsAt = Date.now() + budgetMs;
    let started = 0;
    let open = await listWaitingWorkspaces(database);
    while (open.length > 0) {
      const unfinished: string[] = [];
      await forEachOf(open, async (workspaceId) => {
        if (Date.now() >= endsAt) {
          return;
        }
        await ignorePlatformErrors(tools, 'HubSpot did not say who is a customer', async () => {
          const page = await answerPage(tools, workspaceId);
          started += page.started;
          if (page.hasMore) {
            unfinished.push(workspaceId);
          }
        });
      });
      open = unfinished;
    }
    if (started > 0) {
      await nudgeAutomations(signalWithStart);
    }
  };
}
