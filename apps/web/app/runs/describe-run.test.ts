import type { RunRecord } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  countRunLeads,
  describePhoneNote,
  describeRunBadge,
  isRunActive,
  listRunCredits,
  listRunResults,
} from './describe-run.ts';

const run: RunRecord = {
  id: '0193b4c0-0000-7000-8000-000000000001',
  revision: 4,
  columnId: '0193b4c0-0000-7000-8000-000000000002',
  columnName: 'Work email',
  output: 'work_email',
  status: 'finished',
  pauseReason: null,
  leadCount: 120,
  doneCount: 120,
  found: 96,
  noMatch: 16,
  failed: 8,
  skipped: 0,
  spentMicros: 587_000,
  limitMicros: 800_000,
  createdAt: '2026-12-23T16:05:00.000Z',
  finishedAt: '2026-12-23T16:20:00.000Z',
  sheetId: '0193b4c0-0000-7000-8000-000000000003',
  sheetName: 'Clinic owners',
};

test('a finished run counts all its leads, another one those that are done', () => {
  expect(countRunLeads(run)).toBe('120');
  expect(countRunLeads({ ...run, status: 'stopped', doneCount: 64 })).toBe('64 of 120');
  expect(describePhoneNote(run, '23 Dec')).toBe('23 Dec, 120 leads, 58.7 credits');
  expect(describePhoneNote({ ...run, status: 'ended', doneCount: 0, leadCount: 1 }, '19 Dec')).toBe(
    '19 Dec, 0 of 1 lead, 58.7 credits',
  );
});

test('lists the results and names leads that were not looked up only if there are any', () => {
  expect(listRunResults(run).map(({ name, value }) => `${name} ${value}`)).toEqual([
    'Found 96',
    'No match 16',
    'Failed 8',
  ]);
  expect(listRunResults({ ...run, skipped: 1200 }).at(-1)).toEqual({
    name: 'Not looked up',
    value: '1,200',
  });
});

test('lists what the run cost', () => {
  const list = (changes: Partial<RunRecord>) =>
    listRunCredits({ ...run, ...changes }).map(({ name, value }) => `${name}: ${value}`);

  expect(list({})).toEqual([
    'Spent: 58.7 credits',
    'For each email found: 0.6 credits',
    'Spending limit: 80 credits',
  ]);
  expect(list({ output: 'job_title', limitMicros: null })).toEqual([
    'Spent: 58.7 credits',
    'For each job title found: 0.6 credits',
    'Spending limit: No limit',
  ]);
  expect(list({ found: 0, spentMicros: 0 })).toEqual([
    'Spent: 0 credits',
    'Spending limit: 80 credits',
  ]);
});

test('shows one mark and word for each status', () => {
  expect(describeRunBadge({ status: 'stopping' })).toEqual({ status: 'paused', words: 'Pausing' });
  expect(describeRunBadge({ status: 'finished' })).toEqual({ status: 'done', words: 'Finished' });
  expect(isRunActive({ status: 'ending' })).toBe(true);
  expect(isRunActive({ status: 'paused' })).toBe(false);
});
