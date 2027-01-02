import type { AdAccountAccess, MatchDetails, SendResult } from '@swift-wing/connections';
import {
  forgetFirstTries,
  hasMembersToAdd,
  listMembersToRemove,
  listStayingMembers,
  saveAddedMembers,
  saveRemovedMembers,
  startAddingMembers,
} from '@swift-wing/database';
import type { AddedMember, BatchMember, SyncFailure } from '@swift-wing/database';
import type { AudienceActivities, BatchResult, Plan } from './audience-activity-types.ts';
import {
  callPlatform,
  findOpenTarget,
  isAwake,
  mayAddPeople,
  readPlanMark,
} from './audience-tools.ts';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';
import { leaveOutShared, openDetails, readSent } from './member-details.ts';

const longestPlanMs = 15 * 60_000;

type Batch = {
  target: OpenTarget;
  audienceId: string;
  syncId: string | null;
  earlierWaits: number;
  members: readonly BatchMember[];
};

function sendMembers(
  tools: AudienceTools,
  { target, audienceId, earlierWaits }: Batch,
  { action, people }: { action: 'addPeople' | 'removePeople'; people: readonly MatchDetails[] },
) {
  const send = ({ accessToken, accountId, loginAccountId }: AdAccountAccess): Promise<SendResult> =>
    target.adapter[action]({ accessToken, accountId, loginAccountId, audienceId, people });
  return callPlatform(tools, { connectionId: target.connectionId, earlierWaits }, send);
}

function describeBatch(
  { access }: AudienceTools,
  { target, audienceId, syncId, members }: Batch,
  requestId: string | undefined,
) {
  return {
    targetId: target.id,
    syncId,
    externalAudienceId: audienceId,
    memberIds: members.map(({ id }) => id),
    requestId,
    at: access.now(),
  };
}

function openPeople({ access }: AudienceTools, { members, target }: Batch) {
  return members.map((member) => openDetails(access, target, member));
}

async function leaveOutStaying(
  { access, database }: AudienceTools,
  { members, target }: Batch,
  people: readonly MatchDetails[],
) {
  const staying = await listStayingMembers(database, {
    targetId: target.id,
    identifiers: members.flatMap(({ identifiers }) => identifiers),
  });
  const kept = new Set(staying.flatMap((member) => readSent(access, target, member).identifiers));
  return people.map((details) => leaveOutShared(details, (identifier) => kept.has(identifier)));
}

async function removeBatch(
  tools: AudienceTools,
  batch: Batch & { roundId: string },
): Promise<BatchResult> {
  const people = openPeople(tools, batch);
  const result = await sendMembers(tools, batch, {
    action: 'removePeople',
    people: batch.syncId === null ? await leaveOutStaying(tools, batch, people) : people,
  });
  if (result.status !== 'answered') {
    return result;
  }
  const { refusedMemberIds, requestId } = result.answer;
  const isSaved = await saveRemovedMembers(tools.database, {
    ...describeBatch(tools, batch, requestId),
    refusedMemberIds,
    roundId: batch.roundId,
  });
  return { status: isSaved ? 'sent' : 'stopped' };
}

const wholeRefusals: readonly SyncFailure[] = [
  'signed_out',
  'no_permission',
  'terms_not_accepted',
  'account_closed',
  'not_eligible',
];

async function addBatch(
  tools: AudienceTools,
  { members, ...request }: AddRequest['batch'] & { members: readonly AddedMember[] },
): Promise<BatchResult> {
  const batch = { ...request, members };
  const result = await sendMembers(tools, batch, {
    action: 'addPeople',
    people: openPeople(tools, batch),
  });
  if (result.status === 'failed' && wholeRefusals.includes(result.failure)) {
    const { syncId, target } = request;
    await forgetFirstTries(tools.database, { targetId: target.id, syncId, members });
  }
  if (result.status !== 'answered') {
    return result;
  }
  const { refusedMemberIds, requestId } = result.answer;
  const isSaved = await saveAddedMembers(tools.database, {
    ...describeBatch(tools, batch, requestId),
    refusedMemberIds,
  });
  return { status: isSaved ? 'sent' : 'stopped' };
}

type AddRequest = {
  batch: Omit<Batch, 'members'> & { syncId: string };
  plan: Plan;
  limit: number;
};

async function isOutdated(tools: AudienceTools, target: OpenTarget, { mark, madeAt }: Plan) {
  const ageMs = tools.access.now().getTime() - new Date(madeAt).getTime();
  return ageMs > longestPlanMs || (await readPlanMark(tools, target)) !== mark;
}

async function addNextBatch(
  tools: AudienceTools,
  { batch, plan, limit }: AddRequest,
): Promise<BatchResult> {
  if (await isOutdated(tools, batch.target, plan)) {
    return { status: 'replan' };
  }
  const members = await startAddingMembers(tools.database, {
    targetId: batch.target.id,
    syncId: batch.syncId,
    limit,
  });
  return members.length === 0 ? { status: 'done' } : addBatch(tools, { ...batch, members });
}

export function createSendAudienceBatch(
  tools: AudienceTools,
): AudienceActivities['sendAudienceBatch'] {
  const { database } = tools;
  return async ({ targetId, syncId, plan, earlierWaits }) => {
    const target = await findOpenTarget(tools, targetId);
    if (target === undefined || !isAwake(target)) {
      return { status: 'stopped' };
    }
    const mayAdd = await mayAddPeople(tools, target);
    if (!mayAdd && (await hasMembersToAdd(database, targetId))) {
      return { status: 'replan' };
    }
    if (target.externalAudienceId === null) {
      return { status: mayAdd ? 'stopped' : 'done' };
    }
    const batch = { target, syncId, earlierWaits, audienceId: target.externalAudienceId };
    const limit = target.adapter.limits.batchSize;
    const leaving = await listMembersToRemove(database, { targetId, syncId, limit });
    if (leaving.length > 0) {
      return removeBatch(tools, { ...batch, members: leaving, roundId: syncId });
    }
    return mayAdd ? addNextBatch(tools, { batch, plan, limit }) : { status: 'done' };
  };
}

export function createSendRemovalBatch(
  tools: AudienceTools,
): AudienceActivities['sendRemovalBatch'] {
  return async ({ targetId, planId, earlierWaits }) => {
    const target = await findOpenTarget(tools, targetId);
    if (target === undefined || target.externalAudienceId === null) {
      return { status: 'stopped' };
    }
    const members = await listMembersToRemove(tools.database, {
      targetId,
      removalPlanId: planId,
      limit: target.adapter.limits.batchSize,
    });
    return members.length === 0
      ? { status: 'done' }
      : removeBatch(tools, {
          target,
          members,
          earlierWaits,
          syncId: null,
          roundId: planId,
          audienceId: target.externalAudienceId,
        });
  };
}
