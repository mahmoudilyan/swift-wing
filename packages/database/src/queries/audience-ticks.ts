import {
  coversPlatform,
  describeTick,
  isAdPlatform,
  listTickPlatforms,
  listUsedWays,
  readGivenTicks,
  tickKinds,
} from '@swift-wing/shared';
import type {
  AdPlatform,
  AudienceInput,
  AudienceMatch,
  AudienceTicks,
  GivenTicks,
  TickKind,
  TickNeed,
} from '@swift-wing/shared';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { audiencePermissions, audienceTargets } from '../schema/index.ts';
import type { audiences } from '../schema/index.ts';
import type { TargetRecord } from './audience-syncs.ts';

type Reader = Pick<Database, 'selectDistinctOn'>;
type AudienceReference = { workspaceId: string; audienceId: string };
type StoredAudience = typeof audiences.$inferSelect;
type StoredTarget = typeof audienceTargets.$inferSelect;
export type NewestTick = Awaited<ReturnType<typeof listNewestTicks>>[number];
export type UnconfirmedPlatform = {
  platform: AdPlatform;
  leftOut: number;
  kept: number;
  otherAnswers: number;
  otherKept: number;
  asks: 'first' | 'again' | 'uncounted' | null;
};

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

export async function listAudiencePlatforms(
  database: Pick<Database, 'select'>,
  audienceId: string,
): Promise<AdPlatform[]> {
  const live = await database
    .select({ platform: audienceTargets.platform })
    .from(audienceTargets)
    .where(and(eq(audienceTargets.audienceId, audienceId), isNull(audienceTargets.removedAt)))
    .orderBy(asc(audienceTargets.id));
  return live.map(({ platform }) => platform).filter(isAdPlatform);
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
      platforms: listTickPlatforms(kind, platforms),
      matchedBy: listUsedWays(listTickPlatforms(kind, platforms), match),
      givenBy: person.userId,
      givenByName: person.userName,
      givenAt: sql`clock_timestamp()`,
    })),
  );
}

function hasTick(
  newest: readonly NewestTick[],
  kind: TickKind,
  {
    match,
    platforms,
    answers,
  }: Pick<AudienceInput, 'match' | 'platforms'> & {
    answers: readonly string[];
  },
) {
  const tick = newest.find((one) => one.kind === kind);
  return (
    tick !== undefined &&
    listTickPlatforms(kind, platforms).every((platform) => coversPlatform(tick, platform, match)) &&
    answers.every((answer) => tick.answers.includes(answer))
  );
}

export async function findUnstoredTicks(
  database: Reader,
  { audienceId, match, platforms, ticks, workspaceId }: AudienceReference & AudienceInput,
): Promise<AudienceTicks> {
  const newest = await listNewestTicks(database, { workspaceId, audienceId });
  const choices = { match, platforms, answers: [] };
  return {
    answers: hasTick(newest, 'agreement', { ...choices, answers: ticks.answers })
      ? []
      : ticks.answers,
    usNotice: ticks.usNotice && !hasTick(newest, 'us_notice', choices),
    google:
      ticks.google &&
      platforms.includes('google_ads') &&
      !hasTick(newest, 'google_first_party', choices),
  };
}

type TickFacts = { newest: readonly NewestTick[]; match: AudienceMatch };

function findCoveringTick({ newest, match }: TickFacts, kind: TickKind, platform: AdPlatform) {
  return newest.find((tick) => tick.kind === kind && coversPlatform(tick, platform, match));
}

function listOpenNeeds(
  facts: TickFacts,
  { needsCountedAt, tickNeeds }: StoredTarget,
  platform: AdPlatform,
) {
  return tickNeeds.filter(({ kept, kind, leftOut }) => {
    const tick = findCoveringTick(facts, kind, platform);
    const isGivenSince =
      tick !== undefined && (needsCountedAt === null || tick.givenAt > needsCountedAt);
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
  const planned = targets.filter(({ needsCountedAt }) => needsCountedAt !== null);
  const needed = planned.flatMap(({ tickNeeds }) => tickNeeds.filter((need) => need.needed > 0));
  return tickKinds.filter((kind) =>
    planned.length === 0
      ? newest.some((tick) => tick.kind === kind)
      : needed.some((need) => need.kind === kind || kind === 'google_first_party'),
  );
}

function findAsk(facts: TickFacts, expected: readonly TickKind[], platform: AdPlatform) {
  const uncovered = expected
    .filter((kind) => listTickPlatforms(kind, [platform]).length > 0)
    .filter((kind) => findCoveringTick(facts, kind, platform) === undefined);
  if (uncovered.length === 0) {
    return null;
  }
  return facts.newest.some(({ kind }) => uncovered.some((one) => one === kind)) ? 'again' : 'first';
}

export function listUnconfirmed(
  facts: TickFacts,
  targets: readonly StoredTarget[],
): UnconfirmedPlatform[] {
  const expected = listExpectedKinds(facts, targets);
  const isUncounted =
    facts.newest.length === 0 && targets.every(({ needsCountedAt }) => needsCountedAt === null);
  const findOpenAsk = (platform: AdPlatform) =>
    isUncounted ? 'uncounted' : findAsk(facts, expected, platform);
  return targets.flatMap((target) => {
    const { platform, requestedRevision, syncedRevision, tickNeeds } = target;
    if (!isAdPlatform(platform)) {
      return [];
    }
    const { kept, leftOut } = countOpenNeeds(listOpenNeeds(facts, target, platform));
    const otherAnswers = tickNeeds.reduce((total, need) => total + need.otherAnswers, 0);
    const otherKept = tickNeeds.reduce((total, need) => total + need.otherKept, 0);
    const isCounted = leftOut + kept > 0 || requestedRevision === syncedRevision;
    const asks = isCounted ? null : findOpenAsk(platform);
    return leftOut + kept + otherAnswers + otherKept > 0 || asks !== null
      ? [{ platform, leftOut, kept, otherAnswers, otherKept, asks }]
      : [];
  });
}
