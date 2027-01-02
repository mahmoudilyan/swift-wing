import { listPlatformWays } from '@swift-wing/shared';
import type { Confirmed, Platform } from '@swift-wing/shared';
import type { Database } from '../create-database.ts';
import type { TargetRecord } from './audience-syncs.ts';
import { listNewestTicks, readGivenTicksOf, readMatch } from './audience-ticks.ts';
import { findNewestAnswer, readCompanyCountries } from './company-countries.ts';
import { readDataSource } from './data-source.ts';

type Reader = Pick<Database, 'select' | 'selectDistinctOn'>;

function isTakenAway({ audience, removedAt }: TargetRecord) {
  return removedAt !== null || audience.deletedAt !== null;
}

export function isResting(target: TargetRecord) {
  return target.audience.pausedAt !== null || target.isListDeleted || isTakenAway(target);
}

function isStopped(target: TargetRecord, platformsSetUp: readonly Platform[]) {
  return [
    isTakenAway(target) && target.removeFailure === null,
    target.goneAt !== null,
    target.isWorkspaceDeleted,
    target.connectionId === null && !target.isSignedOut,
    !platformsSetUp.includes(target.platform),
  ].includes(true);
}

export async function mayPlan(
  database: Reader,
  target: TargetRecord,
  platformsSetUp: readonly Platform[],
): Promise<boolean> {
  return (
    !isStopped(target, platformsSetUp) && (await readDataSource(database))?.dataKind !== 'sample'
  );
}

export async function mayRemove(
  database: Reader,
  target: TargetRecord,
  platformsSetUp: readonly Platform[],
): Promise<boolean> {
  return target.connectionId !== null && mayPlan(database, target, platformsSetUp);
}

export async function readConfirmed(
  database: Reader,
  target: TargetRecord,
): Promise<Exclude<Confirmed, 'assumed'>> {
  const { answers, hasUsNotice } = await readGivenTicksOf(database, target);
  return { answers, hasUsNotice };
}

async function hasPlatformTick(database: Reader, target: TargetRecord) {
  return (
    target.platform !== 'google_ads' || (await readGivenTicksOf(database, target)).hasGoogleTick
  );
}

export async function mayAdd(
  database: Reader,
  target: TargetRecord,
  platformsSetUp: readonly Platform[],
): Promise<boolean> {
  const { workspaceId } = target;
  if (isResting(target)) {
    return false;
  }
  return (
    (await mayRemove(database, target, platformsSetUp)) &&
    (await readCompanyCountries(database, workspaceId)) !== null &&
    (await hasPlatformTick(database, target))
  );
}

export async function readPermissionMark(database: Reader, target: TargetRecord): Promise<string> {
  const [answer, ticks] = await Promise.all([
    findNewestAnswer(database, target.workspaceId),
    listNewestTicks(database, { workspaceId: target.workspaceId, audienceId: target.audience.id }),
  ]);
  return [
    answer?.id ?? 'no countries',
    ...ticks.map(({ id }) => id),
    ...listPlatformWays(target.platform, readMatch(target.audience)),
  ].join(' ');
}
