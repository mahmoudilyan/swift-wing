import { expect, test } from 'vitest';
import { canBeConfirmed, offerAnswers } from './offer-answers.ts';

test('the most common answers are offered, those confirmed before always, and never one too long', () => {
  const people = Array.from({ length: 501 }, (_, person) => ({
    person,
    answers: [`Answer ${person}`, ...(person < 2 ? ['Common'] : [])],
  }));
  const tooLong = { person: 501, answers: ['a'.repeat(301)] };
  const offered = offerAnswers([...people, tooLong], ['Answer 500']);
  expect(offered).toHaveLength(500);
  expect(offered[0]).toEqual({ how: 'Common', count: 2, isNew: true });
  expect(offered.find(({ how }) => how === 'Answer 500')).toMatchObject({ isNew: false });
  expect(offered.some(({ how }) => how.length > 300)).toBe(false);
  expect(offerAnswers(people.slice(0, 1), undefined)).toMatchObject([
    { how: 'Answer 0', isNew: false },
    { how: 'Common', isNew: false },
  ]);
});

test('somebody can be confirmed by one offered answer, or at the opt-out level by the notice', () => {
  const offered = new Set(['On paper']);
  expect(canBeConfirmed({ level: 'agreement', answers: ['Other', 'On paper'] }, offered)).toBe(
    true,
  );
  expect(canBeConfirmed({ level: 'agreement', answers: ['Other'] }, offered)).toBe(false);
  expect(canBeConfirmed({ level: 'opt_out', answers: [] }, new Set())).toBe(true);
});
