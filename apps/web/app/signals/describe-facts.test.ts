import type { SignalFacts } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { exampleNow } from '../../tests/signal-example.ts';
import { describeFacts } from './describe-facts.ts';

type Facts<Kind extends SignalFacts['kind']> = Extract<SignalFacts, { kind: Kind }>;

const moments = { now: new Date(exampleNow), timeZone: 'UTC' };
const link = 'https://jobs.example/controls-engineer';

test('a job post shows its place, its date and the way to it', () => {
  const post: Facts<'job_posted'> = {
    kind: 'job_posted',
    title: 'Controls engineer',
    place: 'Graz',
    link,
    publishedOn: '2026-12-22',
  };
  expect(describeFacts(post, moments)).toEqual([
    { name: 'Place', value: 'Graz' },
    { name: 'Published', value: '22 Dec 2026' },
    { name: 'Job post', value: 'jobs.example', link },
  ]);
  expect(describeFacts({ ...post, place: '' }, moments).map(({ name }) => name)).toEqual([
    'Published',
    'Job post',
  ]);
});

test('a round says when its amount is not known, and who is known to pay', () => {
  const round: Facts<'funding_raised'> = {
    kind: 'funding_raised',
    round: 'Series A',
    amount: null,
    announcedOn: '2026-12-01',
    investors: ['Noor Capital', 'Falak'],
    link: null,
  };
  expect(describeFacts(round, moments)).toEqual([
    { name: 'Amount', value: 'Amount not known' },
    { name: 'Announced', value: '1 Dec 2026' },
    { name: 'Investors', value: 'Noor Capital, Falak' },
  ]);
  const known = { ...round, amount: 12_500_000, investors: [], link: 'https://www.news.example/a' };
  expect(describeFacts(known, moments)).toEqual([
    { name: 'Amount', value: '$12.5 million' },
    { name: 'Announced', value: '1 Dec 2026' },
    { name: 'Article', value: 'news.example', link: 'https://www.news.example/a' },
  ]);
});

test('a meeting shows when it starts, and other signals add nothing', () => {
  const startsAt = '2026-12-29T14:00:00.000Z';
  expect(
    describeFacts({ kind: 'meeting', change: 'booked', meetingType: 'Demo', startsAt }, moments),
  ).toEqual([{ name: 'Meeting starts', value: '29 Dec, 14:00' }]);
  expect(describeFacts({ kind: 'form_sent', path: '/demo' }, moments)).toEqual([]);
});
