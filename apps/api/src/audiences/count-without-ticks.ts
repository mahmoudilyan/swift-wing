import type { GoingPerson } from '@swift-wing/connections';
import { canBeConfirmed, findMissingTicks, listTickGaps, tickKinds } from '@swift-wing/shared';
import type { AdPlatform, Confirmed, GivenTicks, TickKind } from '@swift-wing/shared';

export type PlatformFacts = {
  going: readonly GoingPerson[];
  given: GivenTicks;
  offered: ReadonlySet<string>;
  platform: AdPlatform;
};
type ConfirmedTicks = Exclude<Confirmed, 'assumed'>;

const nobodyConfirmed: ConfirmedTicks = { answers: new Set<string>(), hasUsNotice: false };

function listAskedTicks({ given, going, offered, platform }: PlatformFacts) {
  const missing = new Set(
    going
      .filter((person) => canBeConfirmed(person, offered))
      .flatMap((person) => findMissingTicks(person, platform, given)),
  );
  return tickKinds.filter((kind) => missing.has(kind));
}

function confirmWithout(
  missing: readonly TickKind[],
  asked: readonly TickKind[],
  { given, offered }: PlatformFacts,
): ConfirmedTicks {
  if (missing.includes('google_first_party')) {
    return nobodyConfirmed;
  }
  const isNoticeTicked = asked.includes('us_notice') && !missing.includes('us_notice');
  return {
    answers: missing.includes('agreement') ? given.answers : offered,
    hasUsNotice: given.hasUsNotice || isNoticeTicked,
  };
}

export function countWithoutTicks<Count extends object>(
  facts: PlatformFacts,
  count: (confirmed: ConfirmedTicks) => Count,
) {
  let countOfNobody: Count | undefined;
  const asked = listAskedTicks(facts);
  return listTickGaps(asked).map((missing) => {
    const confirmed = confirmWithout(missing, asked, facts);
    if (confirmed.hasUsNotice || confirmed.answers.size > 0) {
      return { missing, ...count(confirmed) };
    }
    countOfNobody ??= count(nobodyConfirmed);
    return { missing, ...countOfNobody };
  });
}
