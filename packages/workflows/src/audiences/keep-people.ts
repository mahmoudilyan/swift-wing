import { readIdentifiers } from '@swift-wing/connections';
import type { UnconfirmedPerson } from '@swift-wing/connections';
import { keepMembers, listSentMembers } from '@swift-wing/database';
import type { BatchMember } from '@swift-wing/database';
import type { AudienceTools, OpenTarget } from './audience-tools.ts';
import { readSentIdentifiers } from './member-details.ts';

const membersAtOnce = 2000;

type Known = { person: UnconfirmedPerson; identifiers: ReadonlySet<string> };

function createFinder(people: readonly UnconfirmedPerson[]) {
  const byIdentifier = new Map<string, Known[]>();
  for (const person of people) {
    const identifiers = new Set(readIdentifiers(person.details));
    for (const identifier of identifiers) {
      const known = byIdentifier.get(identifier) ?? [];
      known.push({ person, identifiers });
      byIdentifier.set(identifier, known);
    }
  }
  return (sent: readonly string[]) =>
    byIdentifier
      .get(sent[0] ?? '')
      ?.find(({ identifiers }) => sent.every((identifier) => identifiers.has(identifier)))?.person;
}

export async function keepSentPeople(
  { access, database }: AudienceTools,
  target: OpenTarget,
  {
    planId,
    people,
    onPage,
  }: { planId: string; people: readonly UnconfirmedPerson[]; onPage: () => void },
): Promise<UnconfirmedPerson[]> {
  const kept = new Set<UnconfirmedPerson>();
  if (people.length === 0) {
    return [];
  }
  const findPerson = createFinder(people);
  const request = { targetId: target.id, planId, limit: membersAtOnce };
  let after: string | null = null;
  for (;;) {
    const members: BatchMember[] = await listSentMembers(database, { ...request, after });
    const memberIds = members.flatMap((member) => {
      const person = findPerson(readSentIdentifiers(access, target, member));
      if (person === undefined) {
        return [];
      }
      kept.add(person);
      return [member.id];
    });
    await keepMembers(database, { ...request, memberIds });
    onPage();
    after = members.at(-1)?.id ?? null;
    if (members.length < membersAtOnce) {
      return [...kept];
    }
  }
}
