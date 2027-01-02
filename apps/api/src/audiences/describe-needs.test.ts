import type { NewestTick } from '@swift-wing/database';
import { mostAnswers } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeNeeds } from './describe-needs.ts';

const match = { name: false, email: true, phone: false };
const at = new Date('2027-01-02T10:00:00Z');
const plugin = 'Tick box in our plugin';
const agreed = (person: number, ...answers: string[]) => ({
  ...{ person, answers, level: 'agreement' as const },
});
const american = (person: number) => ({ person, answers: [], level: 'opt_out' as const });
const tick = (change: Partial<NewestTick>): NewestTick => ({
  ...{ id: 'one', kind: 'agreement', answers: [], platforms: ['meta'], matchedBy: ['email'] },
  ...{ givenAt: at, givenByName: 'Ines Falk' },
  ...change,
});
const nobody = { waiting: 0, given: null };
const given = { byName: 'Ines Falk', at: at.toISOString(), platforms: ['meta'], ways: ['email'] };

test('the answers are counted once per person, and the most common comes first', () => {
  const going = [
    agreed(0, 'On paper'),
    agreed(1, plugin, 'On paper'),
    agreed(2, plugin),
    agreed(3, plugin),
  ];
  const needs = describeNeeds({
    ...{ match, newest: [] },
    chosen: [
      { platform: 'meta', going },
      { platform: 'linkedin', going: [...going.slice(1), american(4)] },
    ],
  });
  expect(needs).toEqual({
    answers: [
      { how: plugin, count: 3, isNew: false },
      { how: 'On paper', count: 2, isNew: false },
    ],
    ...{ otherAnswers: 0, hasUsPeople: true, hasGooglePeople: false },
    agreement: { waiting: 4, given: null },
    usNotice: { waiting: 1, given: null },
    google: nobody,
    waitingFor: [
      { kinds: ['agreement'], count: 4 },
      { kinds: ['us_notice'], count: 1 },
    ],
  });
});

test('a tick that covers everything leaves nobody waiting, and a new platform does', () => {
  const people = [agreed(0, plugin), american(1)];
  const newest = [tick({ answers: [plugin] }), tick({ kind: 'us_notice' })];
  const meta = { platform: 'meta', going: people } as const;
  expect(describeNeeds({ match, newest, chosen: [meta] })).toMatchObject({
    answers: [{ how: plugin, isNew: false }],
    agreement: { waiting: 0, given },
    usNotice: { waiting: 0, given },
  });
  const both = [meta, { platform: 'google_ads', going: people } as const];
  expect(describeNeeds({ match, newest, chosen: both })).toMatchObject({
    agreement: { waiting: 1, given },
    usNotice: { waiting: 1, given },
    google: { waiting: 2, given: null },
  });
  const byBoth = { ...match, phone: true };
  expect(describeNeeds({ match: byBoth, newest, chosen: [meta] })).toMatchObject({
    agreement: { waiting: 1, given },
  });
});

test('everybody who waits is counted once, with all the ticks they wait for', () => {
  const people = [agreed(0, plugin), agreed(1, plugin), american(2), american(3)];
  const needs = describeNeeds({
    ...{ match, newest: [] },
    chosen: [
      { platform: 'meta', going: people },
      { platform: 'google_ads', going: people.slice(1) },
    ],
  });
  expect(needs).toMatchObject({
    ...{ agreement: { waiting: 2 }, usNotice: { waiting: 2 }, google: { waiting: 3 } },
    waitingFor: [
      { kinds: ['agreement'], count: 1 },
      { kinds: ['agreement', 'google_first_party'], count: 1 },
      { kinds: ['us_notice', 'google_first_party'], count: 2 },
    ],
  });
});

test('an answer that is not in the newest tick is new, letter by letter', () => {
  const newest = [tick({ answers: [plugin, 'Gone'] })];
  const going = [agreed(0, plugin), agreed(1, `${plugin} `), agreed(2, plugin.toUpperCase())];
  const needs = describeNeeds({ match, newest, chosen: [{ platform: 'meta', going }] });
  expect(needs.answers).toEqual([
    { how: plugin.toUpperCase(), count: 1, isNew: true },
    { how: plugin, count: 1, isNew: false },
    { how: `${plugin} `, count: 1, isNew: true },
  ]);
  expect(needs.agreement.waiting).toBe(2);
});

test('at most 500 answers are offered, those confirmed before first, and the others are counted', () => {
  const rare = 'Confirmed before';
  const going = [
    agreed(0, rare),
    ...Array.from({ length: 600 }, (_, index) => [
      agreed(index * 2 + 1, `Answer ${index}`),
      agreed(index * 2 + 2, `Answer ${index}`),
    ]).flat(),
    agreed(5000, 'a'.repeat(301)),
    agreed(5001, 'a'.repeat(301), rare),
  ];
  const needs = describeNeeds({
    ...{ match, newest: [tick({ answers: [rare] })] },
    chosen: [{ platform: 'meta', going }],
  });
  expect(needs.answers).toHaveLength(mostAnswers);
  expect(needs.answers.find(({ how }) => how === rare)).toEqual({
    ...{ how: rare, count: 2, isNew: false },
  });
  expect(needs.agreement.waiting).toBe(499 * 2);
  expect(needs.otherAnswers).toBe(101 * 2 + 1);
});
