import type { GoingPerson } from '@swift-wing/connections';
import type { NewestTick } from '@swift-wing/database';
import {
  adPlatforms,
  canConfirmAnswer,
  findMissingTicks,
  mostAnswers,
  readGivenTicks,
} from '@swift-wing/shared';
import type { AdPlatform, AudienceMatch, TickKind, TickNeeds, TickState } from '@swift-wing/shared';

export type NeedsRequest = {
  chosen: readonly { platform: AdPlatform; going: readonly GoingPerson[] }[];
  match: AudienceMatch;
  newest: readonly NewestTick[];
};

const everyWay = ['name', 'email', 'phone'] as const;

function countAnswers(chosen: NeedsRequest['chosen']) {
  const people = new Map<string, Set<number>>();
  for (const { answers, person } of chosen.flatMap(({ going }) => going)) {
    for (const answer of answers) {
      const known = people.get(answer) ?? new Set();
      people.set(answer, known.add(person));
    }
  }
  return [...people].map(([how, { size }]) => ({ how, count: size }));
}

function chooseAnswers(chosen: NeedsRequest['chosen'], confirmed: readonly string[] | undefined) {
  const known = new Set(confirmed);
  const byCount = countAnswers(chosen)
    .filter(({ how }) => canConfirmAnswer(how))
    .toSorted((left, right) => right.count - left.count || (left.how < right.how ? -1 : 1));
  return [
    ...byCount.filter(({ how }) => known.has(how)),
    ...byCount.filter(({ how }) => !known.has(how)),
  ]
    .slice(0, mostAnswers)
    .toSorted((left, right) => right.count - left.count || (left.how < right.how ? -1 : 1))
    .map((answer) => ({ ...answer, isNew: confirmed !== undefined && !known.has(answer.how) }));
}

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

export function describeNeeds({ chosen, match, newest }: NeedsRequest): TickNeeds {
  const findTick = (wanted: TickKind) => newest.find(({ kind }) => kind === wanted);
  const answers = chooseAnswers(chosen, findTick('agreement')?.answers);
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
      for (const kind of findMissingTicks(asked, platform, given)) {
        const canConfirm = kind !== 'agreement' || asked.answers.some((how) => offered.has(how));
        (canConfirm ? waiting[kind] : others).add(asked.person);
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
      ({ going, platform }) => platform === 'google_ads' && going.length > 0,
    ),
    agreement: describe('agreement'),
    usNotice: describe('us_notice'),
    google: describe('google_first_party'),
  };
}
