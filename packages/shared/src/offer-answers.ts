import type { AskedPerson } from './ad-ticks.ts';
import { canConfirmAnswer, mostAnswers } from './audience-contract.ts';

type AnsweringPerson = Pick<AskedPerson, 'answers'> & { person: number };
type CountedAnswer = { how: string; count: number };

function countAnswers(people: readonly AnsweringPerson[]): CountedAnswer[] {
  const givenBy = new Map<string, number | Set<number>>();
  for (const { answers, person } of people) {
    for (const answer of answers) {
      const known = givenBy.get(answer) ?? person;
      if (known === person) {
        givenBy.set(answer, person);
      } else {
        givenBy.set(answer, (typeof known === 'number' ? new Set([known]) : known).add(person));
      }
    }
  }
  return [...givenBy].map(([how, known]) => ({
    how,
    count: typeof known === 'number' ? 1 : known.size,
  }));
}

function sortByCount(answers: readonly CountedAnswer[]) {
  return answers.toSorted(
    (left, right) => right.count - left.count || (left.how < right.how ? -1 : 1),
  );
}

export function offerAnswers(
  people: readonly AnsweringPerson[],
  confirmed: readonly string[] | undefined,
): (CountedAnswer & { isNew: boolean })[] {
  const known = new Set(confirmed);
  const sorted = sortByCount(countAnswers(people).filter(({ how }) => canConfirmAnswer(how)));
  const offered = [
    ...sorted.filter(({ how }) => known.has(how)),
    ...sorted.filter(({ how }) => !known.has(how)),
  ].slice(0, mostAnswers);
  return sortByCount(offered).map((answer) => ({
    ...answer,
    isNew: confirmed !== undefined && !known.has(answer.how),
  }));
}

export function canBeConfirmed(
  { answers, level }: AskedPerson,
  offered: ReadonlySet<string>,
): boolean {
  return level === 'opt_out' || answers.some((answer) => offered.has(answer));
}
