import {
  coversPlatform,
  describeTick,
  isAdPlatform,
  readGivenTicks,
  tickKinds,
} from '@swift-wing/shared';
import type {
  AdPlatform,
  AudienceInput,
  AudienceMatch,
  GivenTicks,
  TickKind,
  TickNeed,
} from '@swift-wing/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { audiencePermissions } from '../schema/index.ts';
import type { audiences, audienceTargets } from '../schema/index.ts';
import type { TargetRecord } from './audience-syncs.ts';

type Reader = Pick<Database, 'selectDistinctOn'>;
type AudienceReference = { workspaceId: string; audienceId: string };
type StoredAudience = typeof audiences.$inferSelect;
type StoredTarget = typeof audienceTargets.$inferSelect;
export type NewestTick = Awaited<ReturnType<typeof listNewestTicks>>[number];
export type UnconfirmedPlatform = { platform: AdPlatform; leftOut: number; kept: number };

export function readMatch({
  matchesEmail,
  matchesName,
  matchesPhone,
}: Pick<StoredAudience, 'matchesEmail' | 'matchesName' | 'matchesPhone'>): AudienceMatch {
  return { name: matchesName, email: matchesEmail, phone: matchesPhone };
}

export function listNewestTicks(database: Reader, { workspaceId, audienceId }: AudienceReference) {
  const { answers, givenAt, givenByName, id, kind, matchedBy, platforms } = audiencePermissions;
  return database
    .selectDistinctOn([kind], { answers, givenAt, givenByName, id, kind, matchedBy, platforms })
    .from(audiencePermissions)
    .where(
      and(
        eq(audiencePermissions.workspaceId, workspaceId),
        eq(audiencePermissions.audienceId, audienceId),
        inArray(kind, [...tickKinds]),
      ),
    )
    .orderBy(kind, desc(givenAt), desc(id));
}

export async function readGivenTicksOf(
  database: Reader,
  { audience, platform, workspaceId }: TargetRecord,
): Promise<GivenTicks> {
  const newest = await listNewestTicks(database, { workspaceId, audienceId: audience.id });
  return readGivenTicks(newest, platform, readMatch(audience));
}

function listWays({ name, email, phone }: AudienceMatch) {
  return [...(name ? ['name'] : []), ...(email ? ['email'] : []), ...(phone ? ['phone'] : [])];
}

export async function giveTicks(
  transaction: Transaction,
  {
    audienceId,
    match,
    name,
    person,
    platforms,
    ticks,
    workspaceId,
  }: AudienceReference & AudienceInput & { person: { userId: string; userName: string } },
): Promise<void> {
  const isTicked: Record<TickKind, boolean> = {
    agreement: ticks.answers.length > 0,
    us_notice: ticks.usNotice,
    google_first_party: ticks.google && platforms.includes('google_ads'),
  };
  const given = tickKinds.filter((kind) => isTicked[kind]);
  if (given.length === 0) {
    return;
  }
  await transaction.insert(audiencePermissions).values(
    given.map((kind) => ({
      workspaceId,
      audienceId,
      audienceName: name,
      kind,
      wording: describeTick(kind, platforms),
      answers: kind === 'agreement' ? ticks.answers : [],
      platforms,
      matchedBy: listWays(match),
      givenBy: person.userId,
      givenByName: person.userName,
      givenAt: sql`clock_timestamp()`,
    })),
  );
}

type TickFacts = { newest: readonly NewestTick[]; match: AudienceMatch };

function findCoveringTick({ newest, match }: TickFacts, kind: TickKind, platform: AdPlatform) {
  return newest.find((tick) => tick.kind === kind && coversPlatform(tick, platform, match));
}

function listOpenNeeds(
  facts: TickFacts,
  { listReadAt, tickNeeds }: StoredTarget,
  platform: AdPlatform,
) {
  return tickNeeds.filter(({ kept, kind, leftOut }) => {
    const tick = findCoveringTick(facts, kind, platform);
    const isGivenSince = tick !== undefined && (listReadAt === null || tick.givenAt > listReadAt);
    return leftOut + kept > 0 && !isGivenSince;
  });
}

function countOpenNeeds(open: readonly TickNeed[]) {
  const ofEverybody = open.filter(({ kind }) => kind === 'google_first_party');
  const counted = ofEverybody.length > 0 ? ofEverybody : open;
  return {
    leftOut: counted.reduce((total, need) => total + need.leftOut, 0),
    kept: counted.reduce((total, need) => total + need.kept, 0),
  };
}

function listExpectedKinds({ newest }: TickFacts, targets: readonly StoredTarget[]): TickKind[] {
  const planned = targets.filter(({ listReadAt }) => listReadAt !== null);
  const needed = planned.flatMap(({ tickNeeds }) => tickNeeds.filter((need) => need.needed > 0));
  return tickKinds.filter((kind) =>
    planned.length === 0
      ? newest.some((tick) => tick.kind === kind)
      : needed.some((need) => need.kind === kind || kind === 'google_first_party'),
  );
}

export function listUnconfirmed(
  facts: TickFacts,
  targets: readonly StoredTarget[],
): UnconfirmedPlatform[] {
  const expected = listExpectedKinds(facts, targets);
  return targets.flatMap((target) => {
    const { platform, requestedRevision, syncedRevision } = target;
    if (!isAdPlatform(platform)) {
      return [];
    }
    const open = listOpenNeeds(facts, target, platform);
    const isUncovered =
      requestedRevision > syncedRevision &&
      expected
        .filter((kind) => kind !== 'google_first_party' || platform === 'google_ads')
        .some((kind) => findCoveringTick(facts, kind, platform) === undefined);
    return open.length > 0 || isUncovered ? [{ platform, ...countOpenNeeds(open) }] : [];
  });
}
