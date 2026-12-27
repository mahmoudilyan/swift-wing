import {
  failSync,
  finishSync,
  forgetExternalAudience,
  markOptOutsRead,
  readConnection,
  readTarget,
} from '@swift-wing/database';
import type { TargetRecord } from '@swift-wing/database';
import { describeFailureNotice } from '@swift-wing/shared';
import type { AudienceActivities } from './audience-activity-types.ts';
import type { AudienceTools } from './audience-tools.ts';
import { signalAudienceResults } from './signal-audiences.ts';

export function createFinishAudienceSync(
  tools: AudienceTools,
): AudienceActivities['finishAudienceSync'] {
  const { access, database, signalWithStart } = tools;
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
    const finished = await readTarget(database, targetId);
    if (finished !== undefined && finished.waitingSince !== null) {
      await signalAudienceResults(signalWithStart, [targetId]);
    }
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

export function createRecordActivities({
  database,
}: AudienceTools): Pick<AudienceActivities, 'finishOptOuts' | 'forgetAudience'> {
  return {
    forgetAudience: async (reference) => {
      await forgetExternalAudience(database, reference);
    },
    finishOptOuts: ({ targetId, listReadAt }) =>
      markOptOutsRead(database, { targetId, listReadAt: new Date(listReadAt) }),
  };
}
