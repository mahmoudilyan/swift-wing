import { expect, test } from 'vitest';
import {
  canBeWatched,
  matchesJob,
  readHtmlText,
  readJobKey,
  signalSettingsSchema,
} from './index.ts';

const post = {
  title: 'Senior Buyer (m/f/d), Riyadh',
  text: 'You run C++ tools and lead sales & marketing.',
};

test.each([
  ['buyer', true],
  ['Senior  buyer', true],
  ['buy', false],
  ['buyer senior', false],
  ['sales', false],
  ['Riyadh', true],
])('finds the words %j in a title: %s', (words, isFound) => {
  expect(matchesJob(post, { words: [words], lookIn: 'title' })).toBe(isFound);
});

test('looks in the title and the text when the whole post is asked for', () => {
  const inPost = (...words: string[]) => matchesJob(post, { words, lookIn: 'post' });
  expect(inPost('sales & marketing')).toBe(true);
  expect(inPost('Buyer')).toBe(true);
  expect(inPost('painter', 'c++')).toBe(true);
  expect(inPost('c')).toBe(false);
  expect(inPost('painter')).toBe(false);
});

test('reads Arabic titles with or without the small marks', () => {
  const title = { title: 'مُدير إقليمي للمبيعات', text: '' };
  expect(matchesJob(title, { words: ['مدير اقليمي'], lookIn: 'title' })).toBe(true);
  expect(matchesJob(title, { words: ['مبيعات'], lookIn: 'title' })).toBe(false);
});

test('one job in several places in the same week has one key', () => {
  const key = (publishedOn: string, title = 'Head of Sales', domain = 'noor.example') =>
    readJobKey({ domain, title, publishedOn });
  expect(key('2026-12-28')).toBe(key('2027-01-03', 'Head of  sales!'));
  expect(key('2026-12-28')).not.toBe(key('2026-12-27'));
  expect(key('2026-12-28')).not.toBe(key('2026-12-28', 'Head of Marketing'));
  expect(key('2026-12-28')).not.toBe(key('2026-12-28', 'Head of Sales', 'oud.example'));
});

test('words without a letter or number are refused', () => {
  const settings = (words: string[]) =>
    signalSettingsSchema.safeParse({
      kind: 'job_posted',
      sheetId: '019b5cf6-73d6-7d9d-8f7c-3e4baaa58c3b',
      words,
      lookIn: 'title',
    }).success;
  expect(settings(['"--"'])).toBe(false);
  expect(settings(['Buyer'])).toBe(true);
});

test('reads the words of a page without its tags', () => {
  const html =
    '<style>p{}</style><p>Sales&nbsp;&amp; <b>marketing</b></p><script>x()</script>&#1605;&#x641;&bad;';
  expect(readHtmlText(html)).toBe('Sales & marketing مف&bad;');
  expect(readHtmlText('&#99999999;')).toBe('');
  expect(readHtmlText('Buyer &#xD800;&#57343;&#0;')).toBe('Buyer');
});

test('says how many companies of a list can be watched', () => {
  expect(canBeWatched({ companyCount: 1240, withoutWebsite: 3 })).toEqual({
    watched: 1000,
    overLimit: 240,
    withoutWebsite: 3,
  });
  expect(canBeWatched({ companyCount: 2, withoutWebsite: 0 })).toEqual({
    watched: 2,
    overLimit: 0,
    withoutWebsite: 0,
  });
});
