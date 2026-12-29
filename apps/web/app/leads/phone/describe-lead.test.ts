import type { LeadCell } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { listColumns, makeColumn, makeLead } from '../store/list-fixture.ts';
import { describeLine, describeRole } from './describe-lead.ts';

const columns = [
  ...listColumns,
  makeColumn(4, { name: 'Phone', field: 'phone', kind: 'waterfall', output: 'phone_number' }),
  makeColumn(5, { name: 'Job title', field: 'job_title' }),
];

function cell(status: LeadCell['status'], reason: LeadCell['reason'] = null): LeadCell {
  return { status, reason, tryNumber: null, isTyped: false };
}

const show = (email: LeadCell, phone: LeadCell, values = {}) =>
  describeLine(makeLead(0, { cells: { 3: email, 4: phone }, values }), columns);

test('the email comes first, then the phone', () => {
  const values = { 3: 'ruth@ospreytile.co', 4: '+1 404 555 0163' };

  expect(show(cell('found'), cell('found'), values)).toEqual({
    status: 'done',
    words: 'ruth@ospreytile.co',
  });
  expect(show(cell('failed'), cell('found'), { 4: '+1 404 555 0163' })?.words).toBe(
    '+1 404 555 0163',
  );
});

test.each([
  [cell('queued'), cell('looking_up'), 'Looking up'],
  [cell('queued'), cell('trying_again'), 'Trying again'],
  [cell('queued'), cell('failed', 'timed_out'), 'Timed out'],
  [cell('no_match'), cell('queued'), 'Queued'],
  [cell('no_match'), cell('no_match'), 'No email, no phone'],
  [cell('no_match'), cell('not_run'), 'No email'],
  [cell('not_run'), cell('no_match'), 'No phone'],
])('one line for %j and %j', (email, phone, words) => {
  expect(show(email, phone)?.words).toBe(words);
});

test('a lead nobody looked up has no line', () => {
  expect(show(cell('not_run'), cell('not_run'))).toBeNull();
});

test('names what somebody does and where, as far as it is known', () => {
  const lead = makeLead(0, {
    values: { 1: 'Ruth Okafor', 2: 'Osprey Tile', 5: 'Operations Manager' },
  });

  expect(describeRole(lead, columns)).toBe('Operations Manager, Osprey Tile');
  const person = makeLead(0, { values: { 1: 'Ruth Okafor', 2: 'Osprey Tile' } });
  expect(describeRole(person, columns)).toBe('Osprey Tile');
  expect(describeRole(makeLead(0, { values: {} }), columns)).toBe('');
});

test('a company without a person shows its domain under its name, never its name twice', () => {
  const withDomain = [...columns, makeColumn(6, { name: 'Domain', field: 'company_domain' })];
  const describe = (values: Record<string, string>) =>
    describeRole(makeLead(0, { values }), withDomain);

  expect(describe({ 2: 'متجر النور', 6: 'noor.example' })).toBe('noor.example');
  expect(describe({ 2: 'متجر النور' })).toBe('');
  expect(describe({ 6: 'noor.example' })).toBe('');
});
