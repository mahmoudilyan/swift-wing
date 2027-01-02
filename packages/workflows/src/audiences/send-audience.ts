import type { AdAccountAccess, SendResult } from '@swift-wing/connections';
import {
  hasMembersToAdd,
  listMembersToRemove,
  readOptOutMark,
  saveAddedMembers,
  saveRemovedMembers,
  startAddingMembers,
} from '@swift-wing/database';
import type { BatchMember } from '@swift-wing/database';
import type { AudienceActivities, BatchResult } from './audience-activity-types.ts';
import { callPlatform, findOpenTarget, isAwake, mayAddPeople } from './audience-tools.ts';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';
import { openDetails } from './member-details.ts';

type Batch = {
  target: OpenTarget;
  audienceId: string;
  syncId: string | null;
  earlierWaits: number;
  members: readonly BatchMember[];
};

function sendMembers(
  tools: AudienceTools,
  { target, audienceId, earlierWaits, members }: Batch,
  action: 'addPeople' | 'removePeople',
) {
  const people = members.map((member) => openDetails(tools.access, target, member));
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

async function removeBatch(tools: AudienceTools, batch: Batch): Promise<BatchResult> {
  const result = await sendMembers(tools, batch, 'removePeople');
  if (result.status !== 'answered') {
    return result;
  }
  const isSaved = await saveRemovedMembers(
    tools.database,
    describeBatch(tools, batch, result.answer.requestId),
  );
  return { status: isSaved ? 'sent' : 'stopped' };
}

async function addBatch(tools: AudienceTools, batch: Batch): Promise<BatchResult> {
  const result = await sendMembers(tools, batch, 'addPeople');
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
  optOutMark: string;
  limit: number;
};

async function addNextBatch(
  tools: AudienceTools,
  { batch, optOutMark, limit }: AddRequest,
): Promise<BatchResult> {
  const { id, workspaceId } = batch.target;
  if ((await readOptOutMark(tools.database, workspaceId)) !== optOutMark) {
    return { status: 'replan' };
  }
  const members = await startAddingMembers(tools.database, {
    targetId: id,
    syncId: batch.syncId,
    limit,
  });
  return members.length === 0 ? { status: 'done' } : addBatch(tools, { ...batch, members });
}

export function createSendAudienceBatch(
  tools: AudienceTools,
): AudienceActivities['sendAudienceBatch'] {
  const { database } = tools;
  return async ({ targetId, syncId, optOutMark, earlierWaits }) => {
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
    const leaving = await listMembersToRemove(database, { targetId, limit });
    if (leaving.length > 0) {
      return removeBatch(tools, { ...batch, members: leaving });
    }
    return mayAdd ? addNextBatch(tools, { batch, optOutMark, limit }) : { status: 'done' };
  };
}

export function createSendOptOutBatch(tools: AudienceTools): AudienceActivities['sendOptOutBatch'] {
  return async ({ targetId, planId, earlierWaits }) => {
    const target = await findOpenTarget(tools, targetId);
    if (target === undefined || target.externalAudienceId === null) {
      return { status: 'stopped' };
    }
    const members = await listMembersToRemove(tools.database, {
      targetId,
      planId,
      limit: target.adapter.limits.batchSize,
    });
    return members.length === 0
      ? { status: 'done' }
      : removeBatch(tools, {
          target,
          members,
          earlierWaits,
          syncId: null,
          audienceId: target.externalAudienceId,
        });
  };
}
