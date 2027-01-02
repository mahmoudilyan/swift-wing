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
  ...{ agreement: open, usNotice: open, google: nobody, waitingFor: [] },
};
const nothingNew = { platforms: [], ways: [], answerCount: 0, isOtherList: false };
const settled = { isEmptied: false, news: nothingNew, waiting: 0 };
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
    const kept = keepSeenTicks(seen, { ...choices, ...change });
    expect(kept).toMatchObject({ agreement: { isEmptied: true }, us_notice: { isEmptied: true } });
    expect(readTicks(needs, choices, kept)).toEqual(noTick);
  }
  const narrower: Choices = { ...choices, platforms: ['meta'] };
  expect(readTicks(needs, narrower, seen)).toEqual(everyTick);
  expect(keepSeenTicks(seen, narrower)).toEqual(seen);
});

test('a tick that covers everything is shown as given and is not sent again', () => {
  const state = { waiting: 0, given };
  const covered = { ...needs, agreement: state, usNotice: state };
  expect(listShownTicks(covered, choices, seen)).toEqual([
    { kind: 'agreement', status: 'given', given, ...settled },
    { kind: 'us_notice', status: 'given', given, ...settled },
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

test('a tick that the person set and a change emptied says why', () => {
  const news = (change: Partial<Choices>, now = needs) =>
    listShownTicks(now, { ...choices, ...change }, seen).map((tick) => [
      ...[tick.status, tick.isEmptied, tick.news],
    ]);
  const emptied = (change: object) => ['open', true, { ...nothingNew, ...change }];
  const google = emptied({ platforms: ['google_ads'] });
  const wider = { platforms: [...choices.platforms, 'google_ads' as const] };
  expect(news(wider)).toEqual([google, google]);
  const phone = emptied({ ways: ['phone'] });
  const byPhone = { match: { ...choices.match, phone: true } };
  expect(news(byPhone)).toEqual([phone, phone]);
  const other = emptied({ isOtherList: true });
  expect(news({ listId: 'other' }, { ...needs, answers: [paper] })).toEqual([other, other]);
  const later = { ...needs, answers: [...needs.answers, { how: 'Later', count: 1, isNew: false }] };
  expect(news({}, later)).toEqual([
    emptied({ answerCount: 1 }),
    ['ticked', false, { ...nothingNew }],
  ]);
  expect(listShownTicks(needs, choices, {}).map(({ isEmptied }) => isEmptied)).toEqual([
    ...[false, false],
  ]);
});

test('a way that no chosen platform uses empties nothing', () => {
  const atLinkedin: Choices = { ...choices, platforms: ['linkedin'] };
  const ticked = { agreement: seeTick(atLinkedin, needs) };
  const byPhone = { ...atLinkedin, match: { ...choices.match, phone: true } };
  expect(keepSeenTicks(ticked, byPhone)).toEqual(ticked);
  expect(readTicks(needs, byPhone, ticked).answers).toHaveLength(2);
  const both: Choices = { ...byPhone, platforms: ['linkedin', 'meta'] };
  expect(readTicks(needs, both, ticked)).toEqual(noTick);
  expect(listShownTicks(needs, both, keepSeenTicks(ticked, both))[0]?.news).toEqual({
    ...{ ...nothingNew, platforms: ['meta'] },
  });
});

test('the tick for Google is asked again only for something new at Google', () => {
  const atGoogle = { ...given, platforms: ['google_ads' as const] };
  const google = { waiting: 0, given: atGoogle };
  const withGoogle = { ...needs, hasGooglePeople: true, google };
  const wider: Choices = {
    ...{ ...choices, platforms: ['linkedin', 'meta', 'google_ads'] },
    match: { ...choices.match, name: true },
  };
  const find = (chosen: Choices, state = google, ticked = {}) =>
    listShownTicks({ ...withGoogle, google: state }, chosen, ticked).at(-1);
  expect(find(wider)).toEqual({
    ...{ kind: 'google_first_party', status: 'given', given: atGoogle, ...settled },
  });
  const byPhone = { ...wider, match: { ...wider.match, phone: true } };
  expect(find(byPhone)).toMatchObject({ status: 'open', news: { platforms: [], ways: ['phone'] } });

  const first = { ...choices, platforms: ['google_ads' as const] };
  const ticked = { google_first_party: seeTick(first, needs) };
  const notGiven = { waiting: 3, given: null };
  expect(keepSeenTicks(ticked, wider)).toEqual(ticked);
  expect(listShownTicks({ ...withGoogle, google: notGiven }, wider, ticked).at(-1)?.status).toBe(
    'ticked',
  );
});

test('a new answer asks again, also when its only person was confirmed by another one', () => {
  const answers = [plugin, { ...paper, isNew: true }];
  const agreement = { waiting: 0, given };
  expect(listShownTicks({ ...needs, answers, agreement }, choices, {})[0]).toMatchObject({
    ...{ status: 'open', waiting: 0, news: { ...nothingNew, answerCount: 1 } },
  });
});
