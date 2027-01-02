import { createConnectionAccess, readConnectionSettings } from '@swift-wing/connections';
import { beginSync, saveRemoveFailure } from '@swift-wing/database';
import type { AudienceActivities } from '../audiences/audience-activity-types.ts';
import { createAudienceMaintenance } from '../audiences/audience-maintenance.ts';
import { createAudiencePurge } from '../audiences/audience-purge.ts';
import type { AudienceTools } from '../audiences/audience-tools.ts';
import { createCloseActivities } from '../audiences/close-connection.ts';
import { createEnsureAudience } from '../audiences/ensure-audience.ts';
import {
  createFailAudienceSync,
  createFinishAudienceSync,
  createRecordActivities,
} from '../audiences/finish-audience.ts';
import { createPlanAudienceSync, createPlanRemovals } from '../audiences/plan-audience.ts';
import { createReadAudienceAnswer } from '../audiences/read-answer.ts';
import { createRemoveAudience } from '../audiences/remove-audience.ts';
import { createSendAudienceBatch, createSendRemovalBatch } from '../audiences/send-audience.ts';
import type { AreaActivities, AreaContext } from './area-activities.ts';

export function createAudienceTools({
  database,
  environment,
  log,
  now,
  signalWithStart,
}: AreaContext): AudienceTools {
  const settings = readConnectionSettings(environment);
  const access = createConnectionAccess({ database, settings, log, now });
  return { access, database, log, signalWithStart };
}

export function createAudienceActivities(tools: AudienceTools): AudienceActivities {
  const { access, database } = tools;
  return {
    beginAudienceSync: (targetId) =>
      beginSync(database, {
        targetId,
        platformsSetUp: access.platformsSetUp,
        at: access.now(),
      }),
    ensureAudience: createEnsureAudience(tools),
    planAudienceSync: createPlanAudienceSync(tools),
    sendAudienceBatch: createSendAudienceBatch(tools),
    finishAudienceSync: createFinishAudienceSync(tools),
    failAudienceSync: createFailAudienceSync(tools),
    planRemovals: createPlanRemovals(tools),
    sendRemovalBatch: createSendRemovalBatch(tools),
    readAudienceAnswer: createReadAudienceAnswer(tools),
    removeAudience: createRemoveAudience(tools),
    failAudienceRemoval: ({ targetId }) =>
      saveRemoveFailure(database, { targetId, failure: 'no_answer' }),
    ...createRecordActivities(tools),
    ...createCloseActivities(tools),
  };
}

export function createAudiencesActivities(context: AreaContext): AreaActivities {
  const tools = createAudienceTools(context);
  return {
    activities: { audiences: createAudienceActivities(tools) },
    maintenance: createAudienceMaintenance(tools),
    purge: createAudiencePurge(tools),
  };
}
