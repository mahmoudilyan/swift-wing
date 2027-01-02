import { readIdentifiers } from '@swift-wing/connections';
import type { UnconfirmedPerson } from '@swift-wing/connections';
import { keepMembers, listSentMembers } from '@swift-wing/database';
import type { BatchMember } from '@swift-wing/database';
import type { Reference } from './audience-activity-types.ts';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';
import { readSent } from './member-details.ts';

const membersAtOnce = 2000;

type Known = { person: UnconfirmedPerson; identifiers: ReadonlySet<string> };

function createFinder(people: readonly UnconfirmedPerson[]) {
  const byIdentifier = new Map<string, Known[]>();
  for (const person of people) {
    for (const details of person.waiting) {
      const identifiers = new Set(readIdentifiers(details));
      for (const identifier of identifiers) {
        const known = byIdentifier.get(identifier) ?? [];
        known.push({ person, identifiers });
        byIdentifier.set(identifier, known);
      }
    }
  }
  return (sent: ReturnType<typeof readSent>) =>
    byIdentifier
      .get(sent.identifiers[0] ?? '')
      ?.find(
        ({ identifiers, person }) =>
          sent.identifiers.every((identifier) => identifiers.has(identifier)) &&
          (person.hasAgreed || !sent.hasAgreed),
      )?.person;
}

export async function keepSentPeople(
  { access, database }: AudienceTools,
  target: OpenTarget,
  {
    people,
    onPage,
    ...plan
  }: Reference & {
    planId: string;
    people: readonly UnconfirmedPerson[];
    onPage: () => void;
  },
): Promise<UnconfirmedPerson[]> {
  const kept = new Set<UnconfirmedPerson>();
  if (people.length === 0) {
    return [];
  }
  const findPerson = createFinder(people);
  let after: string | null = null;
  for (;;) {
    const members: BatchMember[] = await listSentMembers(database, {
      ...plan,
      after,
      limit: membersAtOnce,
    });
    const memberIds = members.flatMap((member) => {
      const person = findPerson(readSent(access, target, member));
      if (person === undefined) {
        return [];
      }
      kept.add(person);
      return [member.id];
    });
    const isSaved = await keepMembers(database, { ...plan, memberIds });
    onPage();
    after = members.at(-1)?.id ?? null;
    if (!isSaved || members.length < membersAtOnce) {
      return [...kept];
    }
  }
}
