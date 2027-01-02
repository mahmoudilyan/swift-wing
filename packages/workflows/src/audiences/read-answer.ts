import type { AudienceResult } from '@swift-wing/connections';
import {
  listRequestIds,
  refuseAudience,
  repairAudience,
  saveAudienceAnswer,
} from '@swift-wing/database';
import type { AnswerResult, AudienceActivities } from './audience-activity-types.ts';
import { callPlatform, findOpenTarget } from './audience-tools.ts';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';
import { signalAudienceSyncs } from './signal-audiences.ts';

const longestWaitMs = 72 * 3_600_000;
const ended: AnswerResult = { status: 'ended' };

type WaitingTarget = OpenTarget & { externalAudienceId: string; waitingSince: Date };

function isWaitingTarget(target: OpenTarget | undefined): target is WaitingTarget {
  const { externalAudienceId, removedAt, waitingSince } = target ?? {};
  return Boolean(externalAudienceId) && Boolean(waitingSince) && removedAt === null;
}

function describeWait(
  { access }: AudienceTools,
  { adapter, waitingSince }: WaitingTarget,
): AnswerResult & { ageMs: number } {
  const { firstResultMs } = adapter.limits;
  const ageMs = access.now().getTime() - waitingSince.getTime();
  const firstWaitMs = ageMs < firstResultMs ? firstResultMs - ageMs : firstResultMs;
  return { status: 'waiting', waitingSince: waitingSince.toISOString(), firstWaitMs, ageMs };
}

async function repair({ database, signalWithStart }: AudienceTools, target: WaitingTarget) {
  const { id: targetId, waitingSince } = target;
  if (await repairAudience(database, { targetId, waitingSince })) {
    await signalAudienceSyncs(signalWithStart, [targetId]);
  }
  return ended;
}

async function saveAnswer(
  tools: AudienceTools,
  target: WaitingTarget,
  answer: AudienceResult,
): Promise<AnswerResult> {
  const { id: targetId, waitingSince } = target;
  if (answer.status === 'waiting') {
    const { ageMs, ...wait } = describeWait(tools, target);
    return ageMs > longestWaitMs ? ended : wait;
  }
  if (answer.status === 'expired') {
    return repair(tools, target);
  }
  await saveAudienceAnswer(tools.database, { targetId, waitingSince, ...answer });
  return ended;
}

export function createReadAudienceAnswer(
  tools: AudienceTools,
): AudienceActivities['readAudienceAnswer'] {
  const { database } = tools;
  return async ({ targetId, earlierWaits }) => {
    const target = await findOpenTarget(tools, targetId);
    if (!isWaitingTarget(target)) {
      return ended;
    }
    const { adapter, connectionId, externalAudienceId: audienceId, usableCount } = target;
    const { ageMs, ...wait } = describeWait(tools, target);
    if (ageMs < adapter.limits.firstResultMs) {
      return wait;
    }
    const requestIds = await listRequestIds(database, targetId);
    const result = await callPlatform(tools, { connectionId, earlierWaits }, (account) =>
      adapter.readResult({ ...account, audienceId, requestIds, usableCount }),
    );
    if (result.status === 'answered') {
      return saveAnswer(tools, target, result.answer);
    }
    if (result.status === 'missing') {
      return repair(tools, target);
    }
    if (result.status === 'wait') {
      return result;
    }
    if (result.failure !== 'signed_out') {
      const { failure } = result;
      await refuseAudience(database, { targetId, waitingSince: target.waitingSince, failure });
    }
    return ended;
  };
}
