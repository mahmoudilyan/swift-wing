import {
  failRemovals,
  failSync,
  finishRemovals,
  finishSync,
  forgetExternalAudience,
  readConnection,
  readTarget,
} from '@swift-wing/database';
import type { TargetRecord } from '@swift-wing/database';
import { describeFailureNotice } from '@swift-wing/shared';
import type { AudienceActivities } from './audience-activity-types.ts';
import type { AudienceTools } from './audience-tools.ts';
import { signalAudienceResults } from './signal-audiences.ts';

async function askForResult({ database, signalWithStart }: AudienceTools, targetId: string) {
  const target = await readTarget(database, targetId);
  if (target?.removedAt === null && target.waitingSince !== null) {
    await signalAudienceResults(signalWithStart, [targetId]);
  }
}

export function createFinishAudienceSync(
  tools: AudienceTools,
): AudienceActivities['finishAudienceSync'] {
  const { access, database } = tools;
  return async ({ targetId, syncId, isSent }) => {
    const target = await readTarget(database, targetId);
    if (target === undefined) {
      return;
    }
    await finishSync(database, {
      targetId,
      syncId,
      isSent,
      at: access.now(),
      minimumPeople: access.platforms[target.platform]?.limits.minimumPeople,
    });
    await askForResult(tools, targetId);
  };
}

async function readNames({ database }: AudienceTools, { connectionId }: TargetRecord) {
  const connection =
    connectionId === null ? undefined : await readConnection(database, connectionId);
  return {
    accountName: connection?.externalAccountName ?? null,
    personName: connection?.externalUserName ?? null,
  };
}

export function createFailAudienceSync(
  tools: AudienceTools,
): AudienceActivities['failAudienceSync'] {
  const { access, database } = tools;
  return async ({ targetId, syncId, failure }) => {
    const target = await readTarget(database, targetId);
    if (target === undefined) {
      return;
    }
    const names = await readNames(tools, target);
    await failSync(database, {
      targetId,
      syncId,
      failure,
      at: access.now(),
      words: describeFailureNotice({ platform: target.platform, failure, ...names }),
    });
  };
}

function createFinishRemovals(tools: AudienceTools): AudienceActivities['finishRemovals'] {
  const { access, database } = tools;
  return async (reference) => {
    const target = await readTarget(database, reference.targetId);
    if (target === undefined) {
      return;
    }
    await finishRemovals(database, {
      ...reference,
      minimumPeople: access.platforms[target.platform]?.limits.minimumPeople,
    });
    await askForResult(tools, reference.targetId);
  };
}

export function createRecordActivities(
  tools: AudienceTools,
): Pick<AudienceActivities, 'failRemovals' | 'finishRemovals' | 'forgetAudience'> {
  const { database } = tools;
  return {
    forgetAudience: async (reference) => {
      await forgetExternalAudience(database, reference);
    },
    finishRemovals: createFinishRemovals(tools),
    failRemovals: async (request) => {
      if (request.failure !== 'signed_out') {
        await failRemovals(database, request);
      }
    },
  };
}
