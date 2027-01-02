import { coversPlatform, listTickPlatforms, listUsedWays } from '@swift-wing/shared';
import type {
  AdPlatform,
  AudienceMatch,
  AudienceTicks,
  TickKind,
  TickNeeds,
  TickState,
} from '@swift-wing/shared';

export type Choices = {
  listId: string | null;
  platforms: readonly AdPlatform[];
  match: AudienceMatch;
};
export type SeenTick = Choices & { answers: readonly string[]; isEmptied: boolean };
export type SeenTicks = Partial<Record<TickKind, SeenTick | undefined>>;
export type TickNews = {
  platforms: readonly AdPlatform[];
  ways: readonly (keyof AudienceMatch)[];
  answerCount: number;
  isOtherList: boolean;
};
export type ShownTick = {
  kind: TickKind;
  status: 'given' | 'open' | 'ticked';
  given: TickState['given'];
  isEmptied: boolean;
  news: TickNews;
  waiting: number;
};

const nothingNew: TickNews = { platforms: [], ways: [], answerCount: 0, isOtherList: false };

export function seeTick(choices: Choices, needs: Pick<TickNeeds, 'answers'>): SeenTick {
  return { ...choices, answers: needs.answers.map(({ how }) => how), isEmptied: false };
}

function findUnseen(seen: SeenTick, { listId, match, platforms }: Choices, kind: TickKind) {
  const wanted = listTickPlatforms(kind, platforms);
  const known = wanted.filter((platform) => seen.platforms.includes(platform));
  const knownWays = listUsedWays(listTickPlatforms(kind, seen.platforms), seen.match);
  return {
    platforms: wanted.filter((platform) => !known.includes(platform)),
    ways: listUsedWays(known, match).filter((way) => !knownWays.includes(way)),
    isOtherList: seen.listId !== listId,
  };
}

function hasSeen(seen: SeenTick, choices: Choices, kind: TickKind) {
  const { isOtherList, platforms, ways } = findUnseen(seen, choices, kind);
  return !isOtherList && platforms.length + ways.length === 0;
}

export function keepSeenTicks(seen: SeenTicks, choices: Choices): SeenTicks {
  const keep = (kind: TickKind) => {
    const tick = seen[kind];
    return tick === undefined || hasSeen(tick, choices, kind)
      ? { [kind]: tick }
      : { [kind]: { ...tick, isEmptied: true } };
  };
  return { ...keep('agreement'), ...keep('us_notice'), ...keep('google_first_party') };
}

type Shown = Choices & { kind: TickKind; answers: TickNeeds['answers'] };

function findNewsSinceTick(seen: SeenTick, { answers, kind, ...choices }: Shown): TickNews {
  const unseen = findUnseen(seen, choices, kind);
  const later = unseen.isOtherList ? [] : answers.filter(({ how }) => !seen.answers.includes(how));
  return { ...unseen, answerCount: later.length };
}

function findNewsSinceGiven(
  given: NonNullable<TickState['given']>,
  { answers, kind, match, platforms }: Shown,
): TickNews {
  const wanted = listTickPlatforms(kind, platforms);
  return {
    platforms: wanted.filter((platform) => !given.platforms.includes(platform)),
    ways: listUsedWays(wanted, match).filter((way) => !given.ways.includes(way)),
    answerCount: answers.filter(({ isNew }) => isNew).length,
    isOtherList: false,
  };
}

function coversChoices({ platforms, ways }: NonNullable<TickState['given']>, shown: Shown) {
  return (
    listTickPlatforms(shown.kind, shown.platforms).every((platform) =>
      coversPlatform({ matchedBy: ways, platforms }, platform, shown.match),
    ) && !shown.answers.some(({ isNew }) => isNew)
  );
}

function isTicked(seen: SeenTick, { answers, kind, ...choices }: Shown) {
  return (
    !seen.isEmptied &&
    hasSeen(seen, choices, kind) &&
    answers.every(({ how }) => seen.answers.includes(how))
  );
}

function findNews(shown: Shown, given: TickState['given'], seen: SeenTick | undefined) {
  if (given !== null) {
    return findNewsSinceGiven(given, shown);
  }
  return seen === undefined ? nothingNew : findNewsSinceTick(seen, shown);
}

function showTick(
  shown: Shown,
  { given, waiting }: TickState,
  seen: SeenTick | undefined,
): ShownTick {
  const { kind } = shown;
  if (given !== null && waiting === 0 && coversChoices(given, shown)) {
    return { kind, status: 'given', given, isEmptied: false, news: nothingNew, waiting };
  }
  if (seen !== undefined && isTicked(seen, shown)) {
    return { kind, status: 'ticked', given, isEmptied: false, news: nothingNew, waiting };
  }
  const news = findNews(shown, given, seen);
  return { kind, status: 'open', given, isEmptied: seen !== undefined, news, waiting };
}

export function listShownTicks(
  needs: TickNeeds | undefined,
  choices: Choices,
  seen: SeenTicks,
): ShownTick[] {
  if (needs === undefined) {
    return [];
  }
  const show = (kind: TickKind, state: TickState) =>
    showTick(
      { ...choices, kind, answers: kind === 'agreement' ? needs.answers : [] },
      state,
      seen[kind],
    );
  const isAtGoogle = needs.hasGooglePeople && choices.platforms.includes('google_ads');
  return [
    ...(needs.answers.length > 0 ? [show('agreement', needs.agreement)] : []),
    ...(needs.hasUsPeople ? [show('us_notice', needs.usNotice)] : []),
    ...(isAtGoogle ? [show('google_first_party', needs.google)] : []),
  ];
}

export function readTicks(
  needs: TickNeeds | undefined,
  choices: Choices,
  seen: SeenTicks,
): AudienceTicks {
  const ticked = listShownTicks(needs, choices, seen)
    .filter(({ status }) => status === 'ticked')
    .map(({ kind }) => kind);
  return {
    answers: ticked.includes('agreement') ? (needs?.answers ?? []).map(({ how }) => how) : [],
    usNotice: ticked.includes('us_notice'),
    google: ticked.includes('google_first_party'),
  };
}
