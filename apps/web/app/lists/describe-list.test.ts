import type { ListActivity } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeActivity,
  describeLeads,
  describeListDeletion,
  describeListUses,
  describeSource,
  findListPause,
} from './describe-list.ts';
import type { ListEntry } from './describe-list.ts';

function createEntry(activity: ListActivity): ListEntry {
  return {
    id: '0193b4c0-0000-7000-8000-000000000001',
    name: 'Leads',
    source: 'csv',
    isLive: false,
    leadCount: 1,
    emailCount: null,
    activity,
    changedAt: '2026-12-27T12:00:00.000Z',
    spentMicros: 0,
  };
}

test.each<[ListActivity, string, string]>([
  [{ state: 'adding', done: 150, total: 500 }, 'running', 'Adding people, 150 of 500'],
  [{ state: 'running', done: 13, total: 120 }, 'running', 'Running, 13 of 120'],
  [{ state: 'paused', done: 64, total: 1200 }, 'paused', 'Paused, 64 of 1,200'],
  [{ state: 'ended', done: 210, total: 400 }, 'ended', 'Ended, 210 of 400'],
  [{ state: 'stopped', done: 150, total: 500 }, 'failed', 'Stopped at 150 of 500'],
  [{ state: 'finished' }, 'done', 'Finished'],
  [{ state: 'not_run' }, 'none', 'Not run'],
])('describes the last run %j', (activity, status, words) => {
  expect(describeActivity(activity)).toEqual({ status, words });
});

test('says nothing about runs of a live list', () => {
  expect(describeActivity({ state: 'none' })).toBeNull();
});

test('names where a list comes from', () => {
  expect(describeSource({ source: 'csv', isLive: false })).toBe('CSV');
  expect(describeSource({ source: 'people_search', isLive: false })).toBe('People search');
  expect(describeSource({ source: 'technology', isLive: false })).toBe('Companies');
  expect(describeSource({ source: 'leads', isLive: false })).toBe('Your leads');
  expect(describeSource({ source: 'leads', isLive: true })).toBe('Your leads, live');
});

test('sums up a list in one line', () => {
  expect(describeLeads({ leadCount: 120, emailCount: 13, isLive: false })).toBe(
    '120 leads, 13 emails found',
  );
  expect(describeLeads({ leadCount: 1, emailCount: 1, isLive: false })).toBe(
    '1 lead, 1 email found',
  );
  expect(describeLeads({ leadCount: 2100, emailCount: null, isLive: false })).toBe('2,100 leads');
  expect(describeLeads({ leadCount: 338, emailCount: 338, isLive: true })).toBe('338 leads, live');
});

test('asks again only while a list changes by itself', () => {
  const progress = { done: 1, total: 2 };

  expect(findListPause({ lists: [createEntry({ state: 'adding', ...progress })] })).toBe(5000);
  expect(findListPause({ lists: [createEntry({ state: 'running', ...progress })] })).toBe(5000);
  expect(findListPause({ lists: [createEntry({ state: 'paused', ...progress })] })).toBeNull();
  expect(findListPause({ lists: [] })).toBeNull();
});

test('says what goes with a deleted list', () => {
  expect(describeListDeletion({ leadCount: 314, isLive: false })).toBe(
    'Its 314 leads go with it, and leave any live list they are in. Runs that are going will end.',
  );
  expect(describeListDeletion({ leadCount: 1, isLive: false })).toBe(
    'Its 1 lead goes with it, and leaves any live list it is in. Runs that are going will end.',
  );
  expect(describeListDeletion({ leadCount: 0, isLive: false })).toBe(
    'It has no leads. Runs that are going will end.',
  );
  expect(describeListDeletion({ leadCount: 9, isLive: true })).toBe(
    'Its leads stay in the lists they came from.',
  );
});

const noUses = { audiences: [], workflows: [], signals: [], signalsLeavingOut: [] };

test('names the audiences and workflows that lose their list', () => {
  expect(describeListUses(noUses)).toEqual([]);
  expect(describeListUses({ ...noUses, audiences: ['Buyers'], workflows: ['New leads'] })).toEqual([
    'The audience Buyers stops updating. It adds nobody, and still takes out people who may not be sent any more. After 30 days, everybody from this list is taken out of it.',
    'The workflow New leads uses this list and needs another one.',
  ]);
  expect(
    describeListUses({
      ...noUses,
      audiences: ['A', 'B'],
      workflows: ['One', 'Two', 'Three', 'Four', 'Five'],
    }),
  ).toEqual([
    '2 audiences stop updating: A and B. They add nobody, and still take out people who may not be sent any more. After 30 days, everybody from this list is taken out of these 2 audiences.',
    '5 workflows use this list and need another one: One, Two, Three and 2 more.',
  ]);
});

test('names the signals that lose their list', () => {
  expect(
    describeListUses({ ...noUses, signals: ['Pricing'], signalsLeavingOut: ['Forms'] }),
  ).toEqual([
    'The signal Pricing uses this list and needs another one.',
    'The signal Forms no longer leaves out the companies in this list.',
  ]);
  expect(
    describeListUses({ ...noUses, signals: ['A', 'B'], signalsLeavingOut: ['C', 'D'] }),
  ).toEqual([
    '2 signals use this list and need another one: A and B.',
    '2 signals no longer leave out the companies in this list: C and D.',
  ]);
});

test('names what a search for companies adds', () => {
  const activity = { state: 'adding', done: 150, total: 500 } as const;
  expect(describeActivity(activity, 'technology')?.words).toBe('Adding companies, 150 of 500');
});
