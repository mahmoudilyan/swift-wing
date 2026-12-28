import type { AdPlatform } from '@swift-wing/connections';
import {
  endRunningSync,
  markTargetGone,
  readTarget,
  saveRemoveFailure,
} from '@swift-wing/database';
import type { TargetRecord } from '@swift-wing/database';
import type {
  AudienceActivities,
  BatchResult,
  PlatformProblem,
} from './audience-activity-types.ts';
import { callPlatform } from './audience-tools.ts';
import type { AudienceTools } from './audience-tools.ts';

const longestMakingMs = 60_000;

type LeavingTarget = TargetRecord & { adapter: AdPlatform; connectionId: string };
type Found = { status: 'found'; audienceId: string | undefined } | PlatformProblem;

function isLeaving({ audience, goneAt, isWorkspaceDeleted, removedAt }: TargetRecord) {
  return (
    goneAt === null && (removedAt !== null || audience.deletedAt !== null || isWorkspaceDeleted)
  );
}

async function findMade(
  tools: AudienceTools,
  { adapter, connectionId, externalAudienceId, id: reference }: LeavingTarget,
  earlierWaits: number,
): Promise<Found> {
  if (externalAudienceId !== null) {
    return { status: 'found', audienceId: externalAudienceId };
  }
  const found = await callPlatform(tools, { connectionId, earlierWaits }, (account) =>
    adapter.findAudience({ ...account, reference }),
  );
  return found.status === 'answered' ? { status: 'found', audienceId: found.answer } : found;
}

async function deleteMade(
  tools: AudienceTools,
  target: LeavingTarget,
  earlierWaits: number,
): Promise<{ status: 'gone' } | PlatformProblem> {
  const { adapter, connectionId } = target;
  const made = await findMade(tools, target, earlierWaits);
  if (made.status !== 'found') {
    return made;
  }
  const { audienceId } = made;
  if (audienceId === undefined) {
    return { status: 'gone' };
  }
  const result = await callPlatform(tools, { connectionId, earlierWaits }, (account) =>
    adapter.deleteAudience({ ...account, audienceId }),
  );
  return result.status === 'answered' ? { status: 'gone' } : result;
}

async function removeAtPlatform(
  tools: AudienceTools,
  target: LeavingTarget,
  earlierWaits: number,
): Promise<BatchResult> {
  const { access, database } = tools;
  const { id: targetId } = target;
  const result = await deleteMade(tools, target, earlierWaits);
  if (result.status === 'wait') {
    return result;
  }
  if (result.status !== 'failed') {
    await markTargetGone(database, { targetId, at: access.now() });
    return { status: 'done' };
  }
  if (result.failure === 'signed_out') {
    return { status: 'stopped' };
  }
  await saveRemoveFailure(database, { targetId, failure: result.failure });
  return { status: 'done' };
}

function findMakingTime({ access }: AudienceTools, target: TargetRecord) {
  const { externalAudienceId, makeStartedAt } = target;
  return externalAudienceId === null && makeStartedAt !== null
    ? longestMakingMs - (access.now().getTime() - makeStartedAt.getTime())
    : 0;
}

export function createRemoveAudience(tools: AudienceTools): AudienceActivities['removeAudience'] {
  const { access, database } = tools;
  return async ({ targetId, earlierWaits }) => {
    const found = await readTarget(database, targetId);
    if (found === undefined || !isLeaving(found)) {
      return { status: 'stopped' };
    }
    await endRunningSync(database, { targetId });
    const target = (await readTarget(database, targetId)) ?? found;
    const { connectionId, externalAudienceId, makeStartedAt, platform } = target;
    if (externalAudienceId === null && makeStartedAt === null) {
      await markTargetGone(database, { targetId, at: access.now() });
      return { status: 'done' };
    }
    const adapter = access.platforms[platform];
    if (connectionId === null || adapter === undefined) {
      return { status: 'stopped' };
    }
    const waitMs = findMakingTime(tools, target);
    return waitMs > 0
      ? { status: 'wait', waitMs }
      : removeAtPlatform(tools, { ...target, adapter, connectionId }, earlierWaits);
  };
}
