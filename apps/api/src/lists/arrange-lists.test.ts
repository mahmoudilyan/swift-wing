import { randomUUID } from 'node:crypto';
import type { ListSummary } from '@swift-wing/database';
import { listQuerySchema } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { arrangeLists, describeList } from './arrange-lists.ts';

function describe(name: string, changes: Partial<ListSummary> = {}): ListSummary {
  return {
    id: randomUUID(),
    name,
    source: 'csv',
    isLive: false,
    leadCount: 0,
    emailCount: null,
    state: 'not_run',
    buildProgress: null,
    changedAt: new Date('2026-12-01T00:00:00Z'),
    spentMicros: 0,
    ...changes,
  };
}

const at = (day: number) => new Date(Date.UTC(2026, 11, day));
const lists = [
  describe('Live CEOs', { source: 'leads', isLive: true, state: 'none', changedAt: at(20) }),
  describe('list 10', { changedAt: at(3), leadCount: 5, emailCount: 0, state: 'finished' }),
  describe('Zürich, DACH', { changedAt: at(9), source: 'people_search', state: 'adding' }),
  describe('List 9', { changedAt: at(5), leadCount: 9, emailCount: 4, state: 'stopped' }),
  describe('Copied', { changedAt: at(1), source: 'leads', spentMicros: 5, state: 'paused' }),
];

function show(query: Record<string, string>) {
  return arrangeLists(lists, listQuerySchema.parse(query)).shown.map(({ name }) => name);
}

test('puts the lists changed last on top, and live lists below', () => {
  expect(show({})).toEqual(['Zürich, DACH', 'List 9', 'list 10', 'Copied', 'Live CEOs']);
});

test.each([
  ['name', ['Copied', 'List 9', 'list 10', 'Live CEOs', 'Zürich, DACH']],
  ['source', ['List 9', 'list 10', 'Zürich, DACH', 'Copied', 'Live CEOs']],
  ['leads', ['List 9', 'list 10', 'Live CEOs', 'Zürich, DACH', 'Copied']],
  ['emails', ['List 9', 'list 10', 'Live CEOs', 'Zürich, DACH', 'Copied']],
  ['run', ['Zürich, DACH', 'Copied', 'List 9', 'list 10', 'Live CEOs']],
  ['changed', ['Live CEOs', 'Zürich, DACH', 'List 9', 'list 10', 'Copied']],
  ['credits', ['Copied', 'Live CEOs', 'Zürich, DACH', 'List 9', 'list 10']],
])('sorts by %s', (sort, expected) => {
  expect(show({ sort })).toEqual(expected);
});

test('reverses the order', () => {
  expect(show({ sort: 'name', direction: 'desc' })[0]).toBe('Zürich, DACH');
  expect(show({ sort: 'leads', direction: 'asc' }).at(-1)).toBe('List 9');
});

test('finds lists by name, source and last run', () => {
  expect(show({ q: 'zurich dach' })).toEqual(['Zürich, DACH']);
  expect(show({ q: 'LIST' })).toEqual(['List 9', 'list 10']);
  expect(show({ source: 'leads' })).toEqual(['Copied']);
  expect(show({ source: 'live,people_search' })).toEqual(['Zürich, DACH', 'Live CEOs']);
  expect(show({ run: 'running' })).toEqual(['Zürich, DACH']);
  expect(show({ run: 'not_run,finished' })).toEqual(['List 9', 'list 10']);
  expect(arrangeLists(lists, listQuerySchema.parse({ q: 'list' }))).toMatchObject({
    totalCount: 5,
    matchCount: 2,
  });
});

test('shows a hundred lists a page', () => {
  const many = Array.from({ length: 130 }, (_, index) => describe(`List ${String(index)}`));
  const read = (page: string) => arrangeLists(many, listQuerySchema.parse({ page })).shown;

  expect([read('1').length, read('2').length, read('3').length]).toEqual([100, 30, 0]);
  expect(new Set([...read('1'), ...read('2')]).size).toBe(130);
});

test('tells how far a build or a run is', () => {
  const buildProgress = { done: 150, total: 500 };
  const runProgress = { done: 3, total: 10 };
  const read = (state: ListSummary['state']) =>
    describeList(describe('Leads', { state, buildProgress }), runProgress).activity;

  expect(read('adding')).toEqual({ state: 'adding', ...buildProgress });
  expect(read('stopped')).toEqual({ state: 'stopped', ...buildProgress });
  expect(read('paused')).toEqual({ state: 'paused', ...runProgress });
  expect(read('finished')).toEqual({ state: 'finished' });
  expect(describeList(describe('Leads', { state: 'running' }), undefined).activity).toEqual({
    state: 'running',
    done: 0,
    total: 0,
  });
});
