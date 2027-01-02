import type { AccountAccess, AdPlatform, ConnectionAccess } from '@swift-wing/connections';
import { PlatformError, chooseWaitMs } from '@swift-wing/connections';
import {
  mayAdd,
  mayPlan,
  mayRemove,
  readOptOutMark,
  readPermissionMark,
  readTarget,
} from '@swift-wing/database';
import type { Database, TargetRecord } from '@swift-wing/database';
import { ApplicationFailure } from '@temporalio/activity';
import type { SignalWithStart } from '../client/create-signaler.ts';
import type { Log } from '../client/log.ts';
import type { PlatformProblem } from './audience-activity-types.ts';

export type AudienceTools = {
  access: ConnectionAccess;
  database: Database;
  log: Log;
  signalWithStart: SignalWithStart;
};

export type OpenTarget = TargetRecord & { connectionId: string; adapter: AdPlatform };

export async function findOpenTarget(
  { access, database }: AudienceTools,
  targetId: string,
): Promise<OpenTarget | undefined> {
  const target = await readTarget(database, targetId);
  if (target === undefined) {
    return undefined;
  }
  const { connectionId, platform } = target;
  const adapter = access.platforms[platform];
  const isOpen = await mayRemove(database, target, access.platformsSetUp);
  return isOpen && connectionId !== null && adapter !== undefined
    ? { ...target, connectionId, adapter }
    : undefined;
}

export async function findPlannedTarget(
  { access, database }: AudienceTools,
  targetId: string,
): Promise<TargetRecord | undefined> {
  const target = await readTarget(database, targetId);
  return target !== undefined && (await mayPlan(database, target, access.platformsSetUp))
    ? target
    : undefined;
}

export function mayAddPeople(
  { access, database }: AudienceTools,
  target: TargetRecord,
): Promise<boolean> {
  return mayAdd(database, target, access.platformsSetUp);
}

export async function readPlanMark({ database }: AudienceTools, target: TargetRecord) {
  const marks = [
    readOptOutMark(database, target.workspaceId),
    readPermissionMark(database, target),
  ];
  return (await Promise.all(marks)).join(' ');
}

export function isAwake({ audience, isListDeleted }: TargetRecord) {
  return audience.pausedAt === null && !isListDeleted;
}

const temporaryType = 'PlatformTemporary';

export function isTemporary(error: unknown) {
  return error instanceof ApplicationFailure && error.type === temporaryType;
}

function describeProblem(error: PlatformError, earlierWaits: number): PlatformProblem {
  switch (error.kind) {
    case 'temporary':
      throw ApplicationFailure.retryable(error.message, temporaryType);
    case 'rate_limited':
      return { status: 'wait', waitMs: chooseWaitMs({ error, earlierWaits }) };
    case 'not_found':
      return { status: 'missing' };
    default:
      return { status: 'failed', failure: error.kind };
  }
}

export async function callPlatform<Result>(
  { access }: AudienceTools,
  { connectionId, earlierWaits }: { connectionId: string; earlierWaits: number },
  call: (account: AccountAccess) => Promise<Result>,
): Promise<{ status: 'answered'; answer: Result } | PlatformProblem> {
  try {
    const answer = await access.withAccessToken(connectionId, call, { earlierWaits });
    return { status: 'answered', answer };
  } catch (error) {
    if (error instanceof PlatformError) {
      return describeProblem(error, earlierWaits);
    }
    throw error;
  }
}
