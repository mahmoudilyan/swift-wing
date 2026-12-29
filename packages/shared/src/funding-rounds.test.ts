import { expect, test } from 'vitest';
import {
  confirmRound,
  findFirstNews,
  findSameRound,
  findStory,
  nameRound,
  readRoundKey,
} from './funding-rounds.ts';
import type { FundingEvent } from './funding-rounds.ts';

const day = (text: string) => new Date(`${text}T09:00:00Z`);
const story = {
  firstPublishedAt: day('2026-12-07'),
  lastPublishedAt: day('2026-12-08'),
  amounts: [40_000_000],
};
const round: FundingEvent = {
  id: 'c',
  round: 'Series C',
  amount: 40_000_000,
  happenedOn: '2026-12-07',
  foundAt: day('2026-12-07'),
  investors: ['Mubadala'],
  link: 'https://news.example/sarwa',
};
const old: FundingEvent = {
  ...round,
  ...{ id: 'b', round: 'Series B', amount: 15_000_000, happenedOn: '2021-08-23' },
};
const at = day('2026-12-09');

test('takes the round of the news, never an old one that was found late', () => {
  expect(confirmRound(story, [old, round], at)).toMatchObject({
    id: 'c',
    happenedOn: '2026-12-07',
  });
  expect(confirmRound(story, [old], at)).toBeUndefined();
  expect(confirmRound(story, [], at)).toBeUndefined();
});

test.each([
  ['over 90 days ago', { happenedOn: '2026-09-01' }, false],
  ['long before the news', { happenedOn: '2026-10-20' }, false],
  ['some days before the news', { happenedOn: '2026-11-20' }, true],
  ['in the future', { happenedOn: '2027-02-01' }, false],
  ['with another amount', { amount: 52_000_000 }, false],
  ['without an amount', { amount: null }, true],
  ['without a date, found after the news', { happenedOn: null }, true],
  ['without a date, found before it', { happenedOn: null, foundAt: day('2026-12-06') }, false],
  ['without a date and an amount', { happenedOn: null, amount: null }, false],
])('a round %s', (_, change, isConfirmed) => {
  expect(confirmRound(story, [{ ...round, ...change }], at) !== undefined).toBe(isConfirmed);
});

test('a round without a date takes the day of the news', () => {
  const undated = { ...round, happenedOn: null, foundAt: day('2026-12-09') };
  expect(confirmRound(story, [undated], at)).toMatchObject({ happenedOn: '2026-12-07' });
  expect(confirmRound({ ...story, amounts: [] }, [undated], at)).toBeUndefined();
});

test('prefers the entry that fits the amount and knows most', () => {
  const bare = { ...round, id: 'bare', round: '', investors: [], amount: null };
  expect(confirmRound(story, [bare, round], at)).toMatchObject({ id: 'c' });
});

test('articles about one round are one story', () => {
  const article = (date: string, amounts: number[] = []) => ({ publishedAt: day(date), amounts });
  const bare = { ...story, amounts: [] };
  expect(findStory([story], article('2026-12-20', [40_026_000]))).toBe(story);
  expect(findStory([story], article('2026-12-20'))).toBe(story);
  expect(findStory([story], article('2026-12-05'))).toBe(story);
  expect(findStory([story], article('2026-12-08', [52_000_000]))).toBeUndefined();
  expect(findStory([story], article('2027-02-10', [40_000_000]))).toBeUndefined();
  expect(findStory([bare], article('2026-12-10', [40_000_000]))).toBe(bare);
  expect(findStory([bare], article('2026-12-28', [40_000_000]))).toBeUndefined();
  expect(findStory([bare, story], article('2026-12-08', [40_000_000]))).toBe(story);
});

test.each([
  ['without an amount, weeks earlier', '2026-11-20', [], '2026-11-20'],
  ['about the same amount', '2026-12-01', [40_100_000], '2026-12-01'],
  ['about another amount', '2026-12-01', [15_000_000], '2026-12-07'],
  ['over 30 days earlier', '2026-11-01', [], '2026-12-07'],
  ['that came later', '2026-12-20', [], '2026-12-07'],
])('the first news of a round, beside a story %s', (_, date, amounts, first) => {
  const other = { firstPublishedAt: day(date), lastPublishedAt: day(date), amounts };
  expect(findFirstNews([other, story], story, 40_000_000)).toEqual(day(first));
  expect(findFirstNews([other, story], story, null)).toEqual(day(first));
});

test('two entries of one round are the same round', () => {
  const known = { ...round, happenedOn: '2026-12-07' };
  const same = (change: Partial<typeof known>) =>
    findSameRound([known], { ...known, id: 'other', ...change }) !== undefined;
  expect(same({ happenedOn: '2026-12-20', round: '', amount: null })).toBe(true);
  expect(same({ round: 'Seed' })).toBe(false);
  expect(same({ amount: 5_000_000 })).toBe(false);
  expect(same({ happenedOn: '2026-08-01' })).toBe(false);
  expect(findSameRound([known], { ...known, round: 'Seed', amount: 1 })).toBe(known);
  expect(readRoundKey({ domain: 'sarwa.co', roundId: '1' })).toBe('sarwa.co 1');
});

test.each([
  ['series_c', [], 'Series C'],
  ['series_a1', [], 'Series A1'],
  ['pre_series_a_bridge', [], 'Pre-Series A bridge'],
  ['series_b_plus_plus', [], 'Series B++'],
  ['pre_seed', [], 'Pre-seed'],
  ['seed_plus', [], 'Seed+'],
  [null, ['venture', 'debt'], 'Debt'],
  [null, ['ipo'], 'IPO'],
  [null, ['private_equity'], 'Private equity'],
  [null, ['other', 'series'], ''],
])('names the round %s %j', (type, categories, name) => {
  expect(nameRound(type, categories)).toBe(name);
});
