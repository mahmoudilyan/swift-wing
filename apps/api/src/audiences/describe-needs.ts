import type { GoingPerson } from '@swift-wing/connections';
import type { NewestTick } from '@swift-wing/database';
import {
  adPlatforms,
  canBeConfirmed,
  findMissingTicks,
  offerAnswers,
  readGivenTicks,
  tickKinds,
} from '@swift-wing/shared';
import type { AdPlatform, AudienceMatch, TickKind, TickNeeds, TickState } from '@swift-wing/shared';

export type NeedsRequest = {
  chosen: readonly { platform: AdPlatform; going: readonly GoingPerson[] }[];
  match: AudienceMatch;
  newest: readonly NewestTick[];
};

const everyWay = ['name', 'email', 'phone'] as const;

function describeGiven(tick: NewestTick | undefined): TickState['given'] {
  return tick === undefined
    ? null
    : {
        byName: tick.givenByName,
        at: tick.givenAt.toISOString(),
        platforms: adPlatforms.filter((platform) => tick.platforms.includes(platform)),
        ways: everyWay.filter((way) => tick.matchedBy.includes(way)),
      };
}

function countTogether(waiting: Record<TickKind, ReadonlySet<number>>): TickNeeds['waitingFor'] {
  const groups = new Map<string, TickNeeds['waitingFor'][number]>();
  for (const person of new Set(tickKinds.flatMap((kind) => [...waiting[kind]]))) {
    const kinds = tickKinds.filter((kind) => waiting[kind].has(person));
    const key = kinds.join(' ');
    groups.set(key, { kinds, count: (groups.get(key)?.count ?? 0) + 1 });
  }
  return [...groups.values()];
}

export function describeNeeds({ chosen, match, newest }: NeedsRequest): TickNeeds {
  const findTick = (wanted: TickKind) => newest.find(({ kind }) => kind === wanted);
  const answers = offerAnswers(
    chosen.flatMap(({ going }) => going),
    findTick('agreement')?.answers,
  );
  const offered = new Set(answers.map(({ how }) => how));
  const waiting: Record<TickKind, Set<number>> = {
    agreement: new Set(),
    us_notice: new Set(),
    google_first_party: new Set(),
  };
  const others = new Set<number>();
  for (const { going, platform } of chosen) {
    const given = readGivenTicks(newest, platform, match);
    for (const asked of going) {
      if (!canBeConfirmed(asked, offered)) {
        others.add(asked.person);
        continue;
      }
      for (const kind of findMissingTicks(asked, platform, given)) {
        waiting[kind].add(asked.person);
      }
    }
  }
  const describe = (kind: TickKind) => ({
    waiting: waiting[kind].size,
    given: describeGiven(findTick(kind)),
  });
  return {
    answers,
    otherAnswers: others.size,
    hasUsPeople: chosen.some(({ going }) => going.some(({ level }) => level === 'opt_out')),
    hasGooglePeople: chosen.some(
      ({ going, platform }) =>
        platform === 'google_ads' && going.some((asked) => canBeConfirmed(asked, offered)),
    ),
    agreement: describe('agreement'),
    usNotice: describe('us_notice'),
    google: describe('google_first_party'),
    waitingFor: countTogether(waiting),
  };
}
