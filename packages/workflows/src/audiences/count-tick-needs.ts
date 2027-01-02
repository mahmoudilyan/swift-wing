import type { ChosenPeople, UnconfirmedPerson } from '@swift-wing/connections';
import { findMissingTicks, listNeededTicks, tickKinds } from '@swift-wing/shared';
import type { AdPlatform, AskedPerson, GivenTicks, TickNeed } from '@swift-wing/shared';

type AskedPeople = Pick<ChosenPeople, 'going' | 'unconfirmed'> & {
  kept: readonly UnconfirmedPerson[];
};

export function countTickNeeds(
  { going, kept, unconfirmed }: AskedPeople,
  platform: AdPlatform,
  given: GivenTicks,
): TickNeed[] {
  const staying = new Set<AskedPerson>(kept);
  const needed = [...going, ...unconfirmed].flatMap((person) => listNeededTicks(person, platform));
  const missing = unconfirmed.flatMap((person) =>
    findMissingTicks(person, platform, given).map((kind) => ({
      kind,
      isKept: staying.has(person),
    })),
  );
  return tickKinds
    .map((kind) => {
      const ofKind = missing.filter((one) => one.kind === kind);
      const stayingCount = ofKind.filter(({ isKept }) => isKept).length;
      return {
        kind,
        needed: needed.filter((one) => one === kind).length,
        leftOut: ofKind.length - stayingCount,
        kept: stayingCount,
      };
    })
    .filter((need) => need.needed > 0);
}
