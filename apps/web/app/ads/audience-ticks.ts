import { coversPlatform, listPlatformWays } from '@swift-wing/shared';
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
export type SeenTick = Choices & { answers: readonly string[] };
export type SeenTicks = Partial<Record<TickKind, SeenTick | undefined>>;
export type TickNews = {
  platforms: readonly AdPlatform[];
  ways: readonly (keyof AudienceMatch)[];
  answerCount: number;
};
export type ShownTick = {
  kind: TickKind;
  status: 'given' | 'open' | 'ticked';
  given: TickState['given'];
  news: TickNews;
  waiting: number;
};

const ways = ['name', 'email', 'phone'] as const;

export function seeTick(choices: Choices, needs: Pick<TickNeeds, 'answers'>): SeenTick {
  return { ...choices, answers: needs.answers.map(({ how }) => how) };
}

function hasSeen(seen: SeenTick, { listId, match, platforms }: Choices) {
  return (
    seen.listId === listId &&
    platforms.every((platform) => seen.platforms.includes(platform)) &&
    ways.every((way) => !match[way] || seen.match[way])
  );
}

export function keepSeenTicks(seen: SeenTicks, choices: Choices): SeenTicks {
  const keep = (kind: TickKind) => {
    const tick = seen[kind];
    return tick !== undefined && hasSeen(tick, choices) ? { [kind]: tick } : {};
  };
  return { ...keep('agreement'), ...keep('us_notice'), ...keep('google_first_party') };
}

function findNews({ answers }: TickNeeds, { match, platforms }: Choices, kind: TickKind) {
  return (given: NonNullable<TickState['given']>): TickNews => {
    const used = platforms.flatMap((platform) => listPlatformWays(platform, match));
    return {
      platforms: platforms.filter((platform) => !given.platforms.includes(platform)),
      ways: ways.filter((way) => used.includes(way) && !given.ways.includes(way)),
      answerCount: kind === 'agreement' ? answers.filter(({ isNew }) => isNew).length : 0,
    };
  };
}

function coversChoices(given: TickState['given'], { match, platforms }: Choices) {
  return (
    given !== null &&
    platforms.every((platform) =>
      coversPlatform({ matchedBy: given.ways, platforms: given.platforms }, platform, match),
    )
  );
}

function isTicked(seen: SeenTick | undefined, choices: Choices, answers: readonly string[]) {
  return (
    seen !== undefined &&
    hasSeen(seen, choices) &&
    answers.every((answer) => seen.answers.includes(answer))
  );
}

export function listShownTicks(
  needs: TickNeeds | undefined,
  choices: Choices,
  seen: SeenTicks,
): ShownTick[] {
  if (needs === undefined) {
    return [];
  }
  const show = (kind: TickKind, { given, waiting }: TickState): ShownTick => {
    const answers = kind === 'agreement' ? needs.answers.map(({ how }) => how) : [];
    const isGiven = waiting === 0 && coversChoices(given, choices);
    const openStatus = isTicked(seen[kind], choices, answers) ? 'ticked' : 'open';
    return {
      kind,
      status: isGiven ? 'given' : openStatus,
      given,
      news:
        given === null || isGiven
          ? { platforms: [], ways: [], answerCount: 0 }
          : findNews(needs, choices, kind)(given),
      waiting,
    };
  };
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
