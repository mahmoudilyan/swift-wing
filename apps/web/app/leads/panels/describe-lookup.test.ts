import type { LeadCell, LeadDetail, LeadLookup } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { idOf, makeColumn, makeLead } from '../store/list-fixture.ts';
import { describeLookup, isWaiting, listFacts } from './describe-lookup.ts';

const column = makeColumn(3, { name: 'Work email', kind: 'waterfall', output: 'work_email' });
const lookup: LeadLookup = {
  columnId: idOf(2, 3),
  value: 'ruth@ospreytile.co',
  verification: 'verified',
  source: 'TryKitt',
  note: null,
  lastFailed: false,
  inputs: [],
  milliseconds: 2900,
  costMicros: 9000,
};

function show(cell: Partial<LeadCell>, value = '', change: Partial<LeadLookup> = {}) {
  const detail: LeadDetail = {
    lead: makeLead(4, {
      values: { 3: value },
      cells: { 3: { status: 'found', reason: null, tryNumber: null, isTyped: false, ...cell } },
    }),
    leadCount: 120,
    lookups: [{ ...lookup, ...change }],
  };
  return describeLookup(detail, column);
}

test.each([
  ['a verified answer', {}, {}, 'Verified', false],
  ['an unverified answer', {}, { verification: 'unverified' }, 'Unverified', false],
  ['an answer without a check', {}, { verification: 'no_status' }, null, false],
  [
    'an earlier answer',
    {},
    { lastFailed: true },
    'The last lookup failed. This is the earlier answer.',
    true,
  ],
  ['a typed value', { isTyped: true }, { lastFailed: true }, 'Filled in without a lookup', false],
] as const)('%s', (_name, cell, change, note, canRetry) => {
  expect(show(cell, 'ruth@ospreytile.co', change)).toMatchObject({
    value: 'ruth@ospreytile.co',
    note,
    canRetry,
    canEdit: true,
  });
});

test.each([
  [{ status: 'no_match' }, 'No match', 'Nobody we asked had an answer.'],
  [{ status: 'failed', reason: 'timed_out' }, 'Timed out', 'We did not get an answer.'],
  [{ status: 'failed', reason: 'failed' }, 'Failed', 'We did not get an answer.'],
  [
    { status: 'capped' },
    'Stopped at cap',
    'Looking further would have gone over your limit for one lead.',
  ],
  [
    { status: 'missing_input', reason: 'company' },
    'Missing company',
    'Fill it in, then run this lead again.',
  ],
  [{ status: 'not_run' }, 'Not run', 'This lead has not been looked up.'],
  [{ status: 'queued' }, 'Queued', 'The answer appears here.'],
  [{ status: 'looking_up' }, 'Looking up', 'The answer appears here.'],
  [{ status: 'trying_again' }, 'Trying again', 'The answer appears here.'],
] as const)('%j without a value', (cell, value, note) => {
  expect(show(cell)).toMatchObject({ value, note, canRetry: cell.status === 'failed' });
});

test('only a lead that is not being looked up can be edited', () => {
  expect(show({ status: 'looking_up' }).canEdit).toBe(false);
  expect(show({ status: 'failed' }).canEdit).toBe(true);
});

test('says when somebody asked not to be looked up', () => {
  expect(show({ status: 'no_match' }, '', { note: 'opted_out' }).note).toBe(
    'This person asked not to be looked up.',
  );
  expect(show({ status: 'no_match' }, '', { note: 'do_not_contact' }).note).toBe(
    'This person is on Do not contact.',
  );
});

test('lists the time and the cost that are known', () => {
  expect(listFacts(lookup)).toEqual([
    { name: 'Source', value: 'TryKitt', isTotal: false },
    { name: 'Time', value: '2.9 s', isTotal: false },
    { name: 'Total', value: '0.9 credits', isTotal: true },
  ]);
  expect(listFacts({ ...lookup, source: null, milliseconds: null, costMicros: 0 })).toEqual([
    { name: 'Total', value: '0 credits', isTotal: true },
  ]);
  expect(listFacts(undefined)).toEqual([]);
});

test('a lead waits while one of its cells does', () => {
  const cell = { reason: null, tryNumber: null, isTyped: false };

  expect(isWaiting(makeLead(0, { cells: { 3: { ...cell, status: 'queued' } } }))).toBe(true);
  expect(isWaiting(makeLead(0, { cells: { 3: { ...cell, status: 'failed' } } }))).toBe(false);
});

test.each([
  ['no_match', 'It is not on the website.'],
  ['failed', 'We could not read the website.'],
  ['missing_input', 'Fill in the website, then run this lead again.'],
] as const)('says for a column from the website what %s means', (status, note) => {
  const whatsapp = makeColumn(3, { name: 'WhatsApp', kind: 'waterfall', output: 'whatsapp' });
  const cell = { status, reason: null, tryNumber: null, isTyped: false };
  const detail = {
    lead: makeLead(4, { values: {}, cells: { 3: cell } }),
    leadCount: 1,
    lookups: [],
  };

  expect(describeLookup(detail, whatsapp).note).toBe(note);
});

test.each([
  ['google_rating', '4.6 (212)', '4.6, 212 reviews'],
  ['instagram_followers', '24310', '24,310'],
] as const)('shows the value of %s for reading', (output, value, shown) => {
  const measure = makeColumn(3, { kind: 'waterfall', field: output, output });
  const cell = { status: 'found', reason: null, tryNumber: null, isTyped: false } as const;
  const lead = makeLead(4, { values: { 3: value }, cells: { 3: cell } });

  expect(describeLookup({ lead, leadCount: 1, lookups: [] }, measure).value).toBe(shown);
});

test('says why no ad or rating was found', () => {
  const noteOf = (output: 'google_rating' | 'meta_ads') => {
    const measure = makeColumn(3, { kind: 'waterfall', field: output, output });
    const cell = { status: 'no_match', reason: null, tryNumber: null, isTyped: false } as const;
    const lead = makeLead(4, { values: {}, cells: { 3: cell } });
    return describeLookup({ lead, leadCount: 1, lookups: [] }, measure);
  };
  expect(noteOf('meta_ads')).toMatchObject({
    value: 'None found',
    note: 'No running Meta ad that we saw leads to this website.',
  });
  expect(noteOf('google_rating').note).toBe('No place on Google Maps names this website.');
});
