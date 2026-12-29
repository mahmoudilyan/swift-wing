import { expect, test } from 'vitest';
import { decideBranch } from './evaluate-rules.ts';
import type { LeadFacts } from './evaluate-rules.ts';
import type { WorkflowField, WorkflowRule } from './workflow-definition.ts';

const columnId = '0193b4c0-0000-7000-8000-000000000001';
const verified: WorkflowRule['value'] = { kind: 'state', state: 'verified' };
const notVerified: WorkflowRule['value'] = { kind: 'state', state: 'not_verified' };
const empty: WorkflowRule['value'] = { kind: 'state', state: 'empty' };

function text(...texts: string[]): WorkflowRule['value'] {
  return { kind: 'text', texts };
}

function rule(
  field: WorkflowField,
  operator: WorkflowRule['operator'],
  value: WorkflowRule['value'],
): WorkflowRule {
  return { id: columnId, field: { kind: 'field', field }, operator, value };
}

function decide(single: WorkflowRule, facts: Partial<LeadFacts>) {
  return decideBranch(
    { join: 'and', rules: [single] },
    { fields: {}, columns: {}, isEmailVerified: false, ...facts },
  ).branch;
}

test.each([
  ['is', ['cfo', ' Head of Sales '], 'yes'],
  ['is', ['Head'], 'no'],
  ['is_not', ['cfo', 'head of sales'], 'no'],
  ['is_not', ['Head'], 'yes'],
  ['contains', ['cfo', 'SALES'], 'yes'],
  ['contains', ['cfo'], 'no'],
  ['does_not_contain', ['cfo', 'sales'], 'no'],
  ['does_not_contain', ['cfo'], 'yes'],
] as const)('job title %s %j: %s', (operator, texts, branch) => {
  expect(
    decide(rule('job_title', operator, text(...texts)), {
      fields: { job_title: ' HEAD of Sales' },
    }),
  ).toBe(branch);
});

test('decides by what HubSpot answered, and never without an answer', () => {
  const known: WorkflowRule = {
    ...{ id: columnId, field: { kind: 'hubspot' }, operator: 'is' },
    value: { kind: 'state', state: 'known' },
  };
  const unknown: WorkflowRule = { ...known, operator: 'is_not' };

  expect(decide(known, { isInHubspot: true })).toBe('yes');
  expect(decide(known, { isInHubspot: false })).toBe('no');
  expect(decide(unknown, { isInHubspot: true })).toBe('no');
  expect(decide(unknown, { isInHubspot: false })).toBe('yes');
  expect(() => decide(known, {})).toThrow('HubSpot was not asked');
  expect(() => decide(unknown, {})).toThrow('HubSpot was not asked');
});

test('compares full-width letters like plain ones', () => {
  expect(decide(rule('company', 'is', text('Acme')), { fields: { company: 'Ａｃｍｅ' } })).toBe(
    'yes',
  );
});

test('treats a missing value as empty', () => {
  expect(decide(rule('job_title', 'is', empty), {})).toBe('yes');
  expect(decide(rule('job_title', 'is', empty), { fields: { job_title: ' ' } })).toBe('yes');
  expect(decide(rule('job_title', 'is_not', empty), {})).toBe('no');
  expect(decide(rule('job_title', 'is_not', text('CFO')), {})).toBe('yes');
  expect(decide(rule('job_title', 'contains', text('CFO')), {})).toBe('no');
});

test.each([
  ['1,001-5,000', 1000, 'yes', 'no'],
  ['201-500', 201, 'no', 'no'],
  ['50 people', 1000, 'no', 'yes'],
  ['many', 1, 'no', 'no'],
])('compares the first number of %j with %d', (value, number, over, under) => {
  const facts = { fields: { company_size: value } };
  const limit: WorkflowRule['value'] = { kind: 'number', number };

  expect(decide(rule('company_size', 'is_over', limit), facts)).toBe(over);
  expect(decide(rule('company_size', 'is_under', limit), facts)).toBe(under);
});

test('an empty email is neither verified nor not verified', () => {
  const email = { fields: { work_email: 'ada@acme.com' } };
  const isVerified = rule('work_email', 'is', verified);
  const isNotVerified = rule('work_email', 'is', notVerified);

  expect(decide(isVerified, { ...email, isEmailVerified: true })).toBe('yes');
  expect(decide(isNotVerified, { ...email, isEmailVerified: true })).toBe('no');
  expect(decide(isVerified, email)).toBe('no');
  expect(decide(isNotVerified, email)).toBe('yes');
  expect(decide(isVerified, {})).toBe('no');
  expect(decide(isNotVerified, {})).toBe('no');
});

test('reads a column of the list', () => {
  const single: WorkflowRule = {
    ...rule('name', 'is', text('North')),
    field: { kind: 'column', columnId },
  };

  expect(decide(single, { columns: { [columnId]: 'north' } })).toBe('yes');
  expect(decide(single, {})).toBe('no');
});

test('joins rules with and, or', () => {
  const facts = { fields: { job_title: 'CFO' }, columns: {}, isEmailVerified: false };
  const rules = [rule('job_title', 'is', text('CFO')), rule('company', 'is', text('Acme'))];

  expect(decideBranch({ join: 'and', rules }, facts).branch).toBe('no');
  expect(decideBranch({ join: 'or', rules }, facts).branch).toBe('yes');
});
