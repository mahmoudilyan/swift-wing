import { listPlatformWays } from '@swift-wing/shared';
import type { AudienceMatch, Confirmed, Platform } from '@swift-wing/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { audiencePermissions } from '../schema/index.ts';
import type { TargetRecord } from './audience-syncs.ts';
import { findNewestAnswer, readCompanyCountries } from './company-countries.ts';
import { readDataSource } from './data-source.ts';

type Reader = Pick<Database, 'select' | 'selectDistinctOn'>;
type Tick = Pick<typeof audiencePermissions.$inferSelect, 'kind'>['kind'];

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

function readMatch({ audience }: TargetRecord): AudienceMatch {
  return {
    name: audience.matchesName,
    email: audience.matchesEmail,
    phone: audience.matchesPhone,
  };
}

function listNewestTicks(database: Reader, { audience, workspaceId }: TargetRecord) {
  const { answers, givenAt, id, kind, matchedBy, platforms } = audiencePermissions;
  return database
    .selectDistinctOn([kind], { answers, id, kind, matchedBy, platforms })
    .from(audiencePermissions)
    .where(
      and(
        eq(audiencePermissions.workspaceId, workspaceId),
        eq(audiencePermissions.audienceId, audience.id),
      ),
    )
    .orderBy(kind, desc(givenAt), desc(id));
}

async function readTicks(database: Reader, target: TargetRecord) {
  const { platform } = target;
  const ways = listPlatformWays(platform, readMatch(target));
  const covering = (await listNewestTicks(database, target)).filter(
    (tick) =>
      tick.platforms.includes(platform) && ways.every((way) => tick.matchedBy.includes(way)),
  );
  return (wanted: Tick) => covering.find((tick) => tick.kind === wanted);
}

export async function readConfirmed(
  database: Reader,
  target: TargetRecord,
): Promise<Exclude<Confirmed, 'assumed'>> {
  const findTick = await readTicks(database, target);
  return {
    answers: new Set(findTick('agreement')?.answers),
    hasUsNotice: findTick('us_notice') !== undefined,
  };
}

async function hasPlatformTick(database: Reader, target: TargetRecord) {
  return (
    target.platform !== 'google_ads' ||
    (await readTicks(database, target))('google_first_party') !== undefined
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
    listNewestTicks(database, target),
  ]);
  return [
    answer?.id ?? 'no countries',
    ...ticks.map(({ id }) => id),
    ...listPlatformWays(target.platform, readMatch(target)),
  ].join(' ');
}
