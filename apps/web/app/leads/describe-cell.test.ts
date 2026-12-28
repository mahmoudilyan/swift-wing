import type { LeadCell } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeProgress,
  describeStatus,
  isLookingUp,
  nameLead,
  readCell,
  readWidth,
} from './describe-cell.ts';

const cell = (change: Partial<LeadCell>): LeadCell => ({
  status: 'not_run',
  reason: null,
  tryNumber: null,
  isTyped: false,
  ...change,
});

test.each([
  [cell({ status: 'queued' }), 'queued', 'Queued'],
  [cell({ status: 'looking_up' }), 'running', 'Looking up'],
  [cell({ status: 'trying_again', tryNumber: 2 }), 'retrying', 'Trying again'],
  [cell({ status: 'no_match' }), 'none', 'No match'],
  [cell({ status: 'failed', reason: 'timed_out' }), 'failed', 'Timed out'],
  [cell({ status: 'failed', reason: 'failed' }), 'failed', 'Failed'],
  [cell({ status: 'capped' }), 'capped', 'Stopped at cap'],
  [cell({ status: 'missing_input', reason: 'name' }), 'none', 'Missing name'],
  [cell({ status: 'missing_input', reason: 'company' }), 'none', 'Missing company'],
  [cell({ status: 'missing_input', reason: 'domain' }), 'none', 'No company website found'],
])('a cell says what happened to it with an icon and words', (given, status, words) => {
  expect(describeStatus(given)).toEqual({ status, words });
});

test('a found value and a cell that never ran need no words', () => {
  expect(describeStatus(cell({ status: 'found' }))).toBe(null);
  expect(describeStatus(cell({}))).toBe(null);
  expect(readCell({ cells: {} }, { key: 4 })).toEqual(cell({}));
});

test('knows which cells an answer is on its way for', () => {
  expect(
    (['queued', 'looking_up', 'trying_again', 'found', 'failed'] as const).map((status) =>
      isLookingUp(cell({ status })),
    ),
  ).toEqual([true, true, true, false, false]);
});

test('a company goes by its name, or its domain', () => {
  const columns = [
    { key: 1, field: 'name' as const },
    { key: 2, field: 'company' as const },
    { key: 3, field: 'company_domain' as const },
  ];
  const company = { 2: 'Noor Store', 3: 'noor.example' };
  expect(nameLead({ number: 5, values: { ...company, 1: 'Ruth Okafor' } }, columns)).toBe(
    'Ruth Okafor',
  );
  expect(nameLead({ number: 5, values: company }, columns)).toBe('Noor Store');
  expect(nameLead({ number: 5, values: { 3: 'noor.example' } }, columns)).toBe('noor.example');
});

test('a lead without a name goes by its number', () => {
  const columns = [{ key: 1, field: 'name' as const }];
  expect(nameLead({ number: 5, values: { 1: 'Ruth Okafor' } }, columns)).toBe('Ruth Okafor');
  expect(nameLead({ number: 5, values: { 1: ' ' } }, columns)).toBe('Lead 5');
  expect(nameLead({ number: 5, values: {} }, [])).toBe('Lead 5');
});

test('a column header says how far its run is', () => {
  const at = (state: 'not_run' | 'active' | 'paused' | 'done') =>
    describeProgress({ progress: { state, done: 1015, total: 1200, found: 104 } });
  expect(describeProgress({ progress: null })).toBe(undefined);
  expect(at('not_run')).toBe('Not run');
  expect(at('active')).toBe('1,015 of 1,200');
  expect(at('paused')).toBe('Paused at 1,015');
  expect(at('done')).toBe('104 found');
});

test('known fields have the width of the design and others their own', () => {
  expect(readWidth({ field: 'work_email', width: 180 })).toBe(304);
  expect(readWidth({ field: 'country', width: 180 })).toBe(180);
  expect(readWidth({ field: null, width: 90 })).toBe(90);
});
