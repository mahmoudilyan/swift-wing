import type { ChosenPeople, UnconfirmedPerson } from '@swift-wing/connections';
import { canBeConfirmed, findMissingTicks, listNeededTicks, tickKinds } from '@swift-wing/shared';
import type { AdPlatform, AskedPerson, GivenTicks, TickNeed } from '@swift-wing/shared';

type AskedPeople = Pick<ChosenPeople, 'going' | 'unconfirmed'> & {
  kept: readonly UnconfirmedPerson[];
  offered: ReadonlySet<string>;
};

export function countTickNeeds(
  { going, kept, offered, unconfirmed }: AskedPeople,
  platform: AdPlatform,
  given: GivenTicks,
): TickNeed[] {
  const staying = new Set<AskedPerson>(kept);
  const asked = unconfirmed.filter((person) => canBeConfirmed(person, offered));
  const others = unconfirmed.filter((person) => !canBeConfirmed(person, offered));
  const otherKept = others.filter((person) => staying.has(person)).length;
  const needed = [...going, ...asked].flatMap((person) => listNeededTicks(person, platform));
  const missing = asked.flatMap((person) =>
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
        otherAnswers: kind === 'agreement' ? others.length - otherKept : 0,
        otherKept: kind === 'agreement' ? otherKept : 0,
      };
    })
    .filter((need) => need.needed + need.otherAnswers + need.otherKept > 0);
}
