import { expect, test } from 'vitest';
import {
  countOnce,
  decideHold,
  findMostViews,
  findVisitWindows,
  isOwnDomain,
  matchesChange,
  matchesPath,
  replayHolds,
} from './signal-rules.ts';
import type { PageView } from './signal-rules.ts';

const hour = 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 1);
const view = (hours: number, change: Partial<PageView> = {}): PageView => ({
  visitorId: 'visitor',
  path: '/pricing',
  title: 'Pricing',
  at: new Date(start + hours * hour),
  ...change,
});
const rule = { pathContains: '/pricing', times: 2, withinDays: 7 };
const listStarts = (views: readonly PageView[], after?: Date, change = {}) =>
  findVisitWindows(views, { ...rule, ...change }, after).map(
    ({ startedAt }) => (startedAt.getTime() - start) / hour,
  );

test.each([
  ['/en/Pricing/', '/pricing', true],
  ['/pricing?utm_source=x', '/pricing', true],
  ['/plans/pricing-2026', 'pricing', true],
  ['/pricing', 'https://acme.example/pricing/', true],
  ['/about', '', true],
  ['/about', '/pricing', false],
  ['/%D8%A7%D9%84%D8%A3%D8%B3%D8%B9%D8%A7%D8%B1', '/الأسعار', true],
])('%s with %s in the address: %s', (path, part, isMatch) => {
  expect(matchesPath(path, part)).toBe(isMatch);
});

test('counts the same page again within 30 seconds once for each visitor', () => {
  const views = [
    view(0),
    view(20 / 3600, { path: '/en/pricing/' }),
    view(20 / 3600, { visitorId: 'other' }),
    view(20 / 3600, { path: '/demo' }),
    view(31 / 3600),
  ];
  expect(countOnce(views.toReversed())).toHaveLength(4);
});

test('one window holds everything a company viewed in it, over all its visitors', () => {
  const views = [
    view(0),
    view(1, { visitorId: 'other', path: '/en/pricing', title: 'Our prices' }),
    view(2, { path: '/pricing/teams', title: 'Teams' }),
    view(3, { path: '/about' }),
  ];
  expect(findVisitWindows(views, rule)).toEqual([
    {
      startedAt: view(0).at,
      happenedAt: view(1).at,
      facts: {
        kind: 'page_viewed',
        path: '/en/pricing',
        title: 'Our prices',
        pages: 2,
        times: 3,
        withinDays: 7,
      },
    },
  ]);
});

test('starts the window at the first view that has enough others close to it', () => {
  expect(listStarts([view(0), view(24 * 8), view(24 * 9)])).toEqual([24 * 8]);
  expect(listStarts([view(0), view(24 * 7)])).toEqual([]);
  expect(listStarts([view(0), view(24 * 7 - 1)])).toEqual([0]);
  expect(listStarts([view(0)])).toEqual([]);
});

test('counts again only after a window is over', () => {
  const views = [0, 1, 24 * 6, 24 * 7, 24 * 8].map((hours) => view(hours));
  expect(listStarts(views)).toEqual([0, 24 * 7]);
  expect(listStarts(views, view(24 * 7).at)).toEqual([24 * 7]);
  expect(listStarts(views, undefined, { times: 1 })).toEqual([0, 24 * 7]);
});

test('later views never move a window that was found', () => {
  const views = [view(0), view(24 * 5), view(24 * 6), view(24 * 9), view(24 * 13)];
  const early = listStarts(views.slice(0, 2));
  expect(early).toEqual([0]);
  expect(listStarts(views).slice(0, 1)).toEqual(early);
});

test('knows the most views of one company in the time', () => {
  expect(
    findMostViews(
      [0, 1, 24 * 8, 24 * 9, 24 * 10].map((hours) => view(hours)),
      rule,
    ),
  ).toBe(3);
  expect(findMostViews([view(0, { path: '/about' })], rule)).toBe(0);
});

test('compares a change with what is watched', () => {
  const happened = { change: 'started', technology: 'zid' } as const;
  const watch = (change: 'started' | 'stopped' | 'any') =>
    matchesChange({ change, technologies: ['salla', 'zid'] }, happened);
  expect([watch('started'), watch('stopped'), watch('any')]).toEqual([true, false, true]);
  expect(matchesChange({ change: 'any', technologies: ['salla'] }, happened)).toBe(false);
});

const facts = {
  isOwnCompany: false,
  isDoNotContact: false,
  isLeftOut: false,
  isCustomer: false,
  lastActedAt: null,
  actedToday: 0,
  happenedAt: new Date(start),
};
const rules = { restDays: 7, mostPerDay: 2 };
const daysAgo = (days: number) => new Date(start - days * 24 * hour);

test.each([
  [{}, null],
  [{ actedToday: 1 }, null],
  [{ actedToday: 2 }, 'daily_limit'],
  [{ actedToday: 2, lastActedAt: daysAgo(1) }, 'resting'],
  [{ lastActedAt: daysAgo(6.9) }, 'resting'],
  [{ lastActedAt: daysAgo(-1) }, 'resting'],
  [{ lastActedAt: daysAgo(7) }, null],
  [{ isLeftOut: true, lastActedAt: daysAgo(1) }, 'left_out'],
  [{ isCustomer: true, lastActedAt: daysAgo(1) }, 'customer'],
  [{ isCustomer: null, actedToday: 2 }, 'waiting_for_hubspot'],
  [{ isCustomer: null, isLeftOut: true }, 'left_out'],
  [{ isLeftOut: true, isDoNotContact: true }, 'do_not_contact'],
  [{ isDoNotContact: true, isOwnCompany: true }, 'own_company'],
])('with %j a hit is held: %s', (change, reason) => {
  expect(decideHold({ ...facts, ...change }, rules)).toBe(reason);
});

test('a signal without rest acts every time', () => {
  const again = { ...facts, lastActedAt: daysAgo(0) };
  expect(decideHold(again, { ...rules, restDays: 0 })).toBeNull();
});

test('replays rest and the daily limit in the order things happened', () => {
  const happening = (companyDomain: string, hours: number) => ({
    ...facts,
    companyDomain,
    happenedAt: view(hours).at,
  });
  const replayed = replayHolds(
    [
      happening('c.example', 3),
      happening('a.example', 0),
      happening('a.example', 1),
      happening('b.example', 2),
      happening('c.example', 25),
    ],
    rules,
  );
  expect(replayed.map(({ companyDomain, hold }) => [companyDomain, hold])).toEqual([
    ['a.example', null],
    ['a.example', 'resting'],
    ['b.example', null],
    ['c.example', 'daily_limit'],
    ['c.example', null],
  ]);
});

test('knows the addresses of the own company', () => {
  expect(isOwnDomain('acme.example', ['www2.acme.example'])).toBe(true);
  expect(isOwnDomain('mail.acme.example', ['acme.example'])).toBe(true);
  expect(isOwnDomain('notacme.example', ['acme.example'])).toBe(false);
  expect(isOwnDomain('acme.example', [])).toBe(false);
});
