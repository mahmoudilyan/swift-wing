import type { TickNeeds, TickState } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { keepSeenTicks, listShownTicks, readTicks, seeTick } from './audience-ticks.ts';
import type { Choices } from './audience-ticks.ts';

const choices: Choices = {
  listId: 'list',
  platforms: ['linkedin', 'meta'],
  match: { name: false, email: true, phone: false },
};
const given: NonNullable<TickState['given']> = {
  ...{ byName: 'Ines Falk', at: '2027-01-02T10:00:00Z' },
  platforms: ['linkedin', 'meta'],
  ways: ['email'],
};
const open = { waiting: 3, given: null };
const nobody = { waiting: 0, given: null };
const plugin = { how: 'Tick box', count: 2, isNew: false };
const paper = { how: 'On paper ', count: 1, isNew: false };
const needs: TickNeeds = {
  ...{ answers: [plugin, paper], otherAnswers: 0, hasUsPeople: true, hasGooglePeople: false },
  ...{ agreement: open, usNotice: open, google: nobody },
};
const nothingNew = { platforms: [], ways: [], answerCount: 0 };
const seen = { agreement: seeTick(choices, needs), us_notice: seeTick(choices, needs) };
const everyTick = { answers: ['Tick box', 'On paper '], usNotice: true, google: false };
const noTick = { answers: [], usNotice: false, google: false };

test('a tick is shown only when somebody needs it', () => {
  const kinds = (change: Partial<TickNeeds>, chosen = choices) =>
    listShownTicks({ ...needs, ...change }, chosen, {}).map(({ kind }) => kind);
  expect(kinds({})).toEqual(['agreement', 'us_notice']);
  expect(kinds({ answers: [] })).toEqual(['us_notice']);
  expect(kinds({ hasUsPeople: false })).toEqual(['agreement']);
  expect(kinds({ hasGooglePeople: true })).toEqual(['agreement', 'us_notice']);
  const atGoogle = { ...choices, platforms: ['google_ads' as const] };
  expect(kinds({ hasGooglePeople: true }, atGoogle)).toEqual([
    ...['agreement', 'us_notice', 'google_first_party'],
  ]);
  expect(listShownTicks(undefined, choices, seen)).toEqual([]);
});

test('only what was ticked is sent, with the answers that are shown', () => {
  expect(readTicks(needs, choices, {})).toEqual(noTick);
  expect(readTicks(needs, choices, seen)).toEqual(everyTick);
  expect(readTicks({ ...needs, answers: [paper] }, choices, seen).answers).toEqual(['On paper ']);
  expect(readTicks({ ...needs, hasUsPeople: false }, choices, seen).usNotice).toBe(false);
  expect(readTicks(undefined, choices, seen)).toEqual(noTick);
});

test('a tick never covers more than what the person saw', () => {
  const later = { how: 'Later', count: 1, isNew: false };
  const withLater = { ...needs, answers: [...needs.answers, later] };
  expect(readTicks(withLater, choices, seen)).toEqual({ ...noTick, usNotice: true });
  const wider: Partial<Choices>[] = [
    { listId: 'other' },
    { platforms: ['linkedin', 'meta', 'google_ads'] },
    { match: { ...choices.match, phone: true } },
  ];
  for (const change of wider) {
    expect(readTicks(needs, { ...choices, ...change }, seen)).toEqual(noTick);
    expect(keepSeenTicks(seen, { ...choices, ...change })).toEqual({});
  }
  const narrower: Choices = { ...choices, platforms: ['meta'] };
  expect(readTicks(needs, narrower, seen)).toEqual(everyTick);
  expect(keepSeenTicks(seen, narrower)).toEqual(seen);
});

test('a tick that covers everything is shown as given and is not sent again', () => {
  const state = { waiting: 0, given };
  const covered = { ...needs, agreement: state, usNotice: state };
  expect(listShownTicks(covered, choices, seen)).toEqual([
    { kind: 'agreement', status: 'given', given, news: nothingNew, waiting: 0 },
    { kind: 'us_notice', status: 'given', given, news: nothingNew, waiting: 0 },
  ]);
  expect(readTicks(covered, choices, seen)).toEqual(noTick);
});

test('something new asks again at once and says what is new', () => {
  const state = { waiting: 0, given };
  const covered = { ...needs, agreement: state, usNotice: state };
  const wider: Choices = {
    ...{ listId: 'list', platforms: ['linkedin', 'meta', 'google_ads'] },
    match: { name: true, email: true, phone: true },
  };
  expect(listShownTicks(covered, wider, {})[0]).toMatchObject({
    status: 'open',
    news: { platforms: ['google_ads'], ways: ['name', 'phone'], answerCount: 0 },
  });
  const onlyMeta: Choices = {
    ...wider,
    platforms: ['meta'],
    match: { ...choices.match, name: true },
  };
  expect(listShownTicks(covered, onlyMeta, {})[0]).toMatchObject({ status: 'given' });

  const answers = [plugin, { ...paper, isNew: true }];
  const more = { ...covered, answers, agreement: { waiting: 1, given } };
  expect(listShownTicks(more, choices, {})).toMatchObject([
    { kind: 'agreement', status: 'open', waiting: 1, news: { ...nothingNew, answerCount: 1 } },
    { kind: 'us_notice', status: 'given' },
  ]);
  expect(readTicks(more, choices, seen)).toEqual({ ...everyTick, usNotice: false });
});
