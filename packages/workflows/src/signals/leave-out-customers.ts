import { PlatformError } from '@swift-wing/connections';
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
const askRefusedAgainMs = 60 * 60_000;
const nothing: Page = { started: 0, hasMore: false };

type Question = { connectionId: string; endsAt: number };
type Page = { started: number; hasMore: boolean };

async function askAbout(
  { access }: AudienceTools,
  { connectionId }: Question,
  hits: readonly WaitingHit[],
): Promise<HitAnswer[]> {
  const records = await findInHubspot(access, { connectionId, people: hits });
  return hits.map(({ hitId, signalId, ...keys }) => ({
    ...{ hitId, signalId },
    isCustomer: listRecordsOf(records, keys).some(({ isCustomer }) => isCustomer),
  }));
}

async function askInHalves(
  tools: AudienceTools,
  question: Question,
  hits: readonly WaitingHit[],
): Promise<HitAnswer[]> {
  if (hits.length === 1) {
    const askAgainAt = new Date(tools.access.now().getTime() + askRefusedAgainMs);
    return hits.map(({ hitId, signalId }) => ({ hitId, signalId, isCustomer: null, askAgainAt }));
  }
  const middle = Math.ceil(hits.length / 2);
  return [
    ...(await decideHits(tools, question, hits.slice(0, middle))),
    ...(await decideHits(tools, question, hits.slice(middle))),
  ];
}

async function decideHits(
  tools: AudienceTools,
  question: Question,
  hits: readonly WaitingHit[],
): Promise<HitAnswer[]> {
  if (Date.now() >= question.endsAt) {
    return [];
  }
  try {
    return await askAbout(tools, question, hits);
  } catch (error) {
    if (error instanceof PlatformError && error.kind === 'refused') {
      return askInHalves(tools, question, hits);
    }
    throw error;
  }
}

async function answerPage(
  { access, database, log }: AudienceTools,
  { isAsking, workspaceId }: { isAsking: boolean; workspaceId: string },
  decide: (hits: readonly WaitingHit[]) => Promise<HitAnswer[]>,
): Promise<Page> {
  const hits = await listWaitingHits(database, {
    ...{ workspaceId, isAsking, at: access.now(), limit: hitsAtOnce },
  });
  if (hits.length === 0) {
    return nothing;
  }
  const answers = await decide(hits);
  const at = access.now();
  const { errors, started } = await answerWaitingHits(database, { workspaceId, at, answers });
  for (const error of errors) {
    log('error', 'A waiting signal could not go on', { reason: hideRowValues(error) });
  }
  return { started, hasMore: hits.length === hitsAtOnce && errors.length === 0 };
}

function letGo(tools: AudienceTools, workspaceId: string) {
  return answerPage(tools, { workspaceId, isAsking: false }, (hits) =>
    Promise.resolve(hits.map(({ hitId, signalId }) => ({ hitId, signalId, isCustomer: null }))),
  );
}

async function askHubspot(tools: AudienceTools, workspaceId: string, endsAt: number) {
  const { access, database } = tools;
  const { platformsSetUp } = access;
  const reader = await findHubspotReader(database, { workspaceId, platformsSetUp });
  if (reader.obstacle !== null) {
    return nothing;
  }
  const { connectionId } = reader;
  return answerPage(tools, { workspaceId, isAsking: true }, (hits) =>
    decideHits(tools, { connectionId, endsAt }, hits),
  );
}

export function createLeaveOutCustomers(tools: AudienceTools): Job {
  const { database, signalWithStart } = tools;
  return async () => {
    const endsAt = Date.now() + budgetMs;
    let started = 0;
    let open = await listWaitingWorkspaces(database);
    while (open.length > 0) {
      const unfinished = new Set<string>();
      const take = async (workspaceId: string, work: Promise<Page>) => {
        const page = await work;
        started += page.started;
        if (page.hasMore) {
          unfinished.add(workspaceId);
        }
      };
      await forEachOf(open, async (workspaceId) => {
        if (Date.now() >= endsAt) {
          return;
        }
        await take(workspaceId, letGo(tools, workspaceId));
        await ignorePlatformErrors(tools, 'HubSpot did not say who is a customer', () =>
          take(workspaceId, askHubspot(tools, workspaceId, endsAt)),
        );
      });
      open = [...unfinished];
    }
    if (started > 0) {
      await nudgeAutomations(signalWithStart);
    }
  };
}
