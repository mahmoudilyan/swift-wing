import { listPlatformWays } from '@swift-wing/shared';
import type { AudienceMatch, Confirmed, Platform } from '@swift-wing/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { audiencePermissions } from '../schema/index.ts';
import type { TargetRecord } from './audience-syncs.ts';
import { readCompanyCountries } from './company-countries.ts';
import { readDataSource } from './data-source.ts';

type Reader = Pick<Database, 'select' | 'selectDistinctOn'>;
type Tick = Pick<typeof audiencePermissions.$inferSelect, 'kind'>['kind'];

function isStopped(target: TargetRecord, platformsSetUp: readonly Platform[]) {
  return [
    target.removedAt !== null,
    target.audience.deletedAt !== null,
    target.isWorkspaceDeleted,
    target.connectionId === null,
    !platformsSetUp.includes(target.platform),
  ].includes(true);
}

export async function mayRemove(
  database: Reader,
  target: TargetRecord,
  platformsSetUp: readonly Platform[],
): Promise<boolean> {
  return (
    !isStopped(target, platformsSetUp) && (await readDataSource(database))?.dataKind !== 'sample'
  );
}

function readMatch({ audience }: TargetRecord): AudienceMatch {
  return {
    name: audience.matchesName,
    email: audience.matchesEmail,
    phone: audience.matchesPhone,
  };
}

async function readTicks(database: Reader, target: TargetRecord) {
  const { audience, platform, workspaceId } = target;
  const { answers, givenAt, id, kind, matchedBy, platforms } = audiencePermissions;
  const newest = await database
    .selectDistinctOn([kind], { answers, kind, matchedBy, platforms })
    .from(audiencePermissions)
    .where(
      and(
        eq(audiencePermissions.workspaceId, workspaceId),
        eq(audiencePermissions.audienceId, audience.id),
      ),
    )
    .orderBy(kind, desc(givenAt), desc(id));
  const ways = listPlatformWays(platform, readMatch(target));
  const covering = newest.filter(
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
  const { audience, isListDeleted, workspaceId } = target;
  if (isListDeleted || audience.pausedAt !== null) {
    return false;
  }
  return (
    (await mayRemove(database, target, platformsSetUp)) &&
    (await readCompanyCountries(database, workspaceId)) !== null &&
    (await hasPlatformTick(database, target))
  );
}
