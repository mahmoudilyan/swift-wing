import type { Rule } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeRule, nameGroup } from './describe-rule.ts';

const choices = { choices: [], allowsOthers: true };

function rule(change: Partial<Rule>): Rule {
  return { kind: 'rule', id: 'r1', field: 'job_title', operator: 'any_of', values: [], ...change };
}

test.each<[string, Partial<Rule>, string, string]>([
  ['titles', { values: ['Buyer', 'Chef'] }, 'Job title is any of', 'Buyer, Chef'],
  ['no value yet', {}, 'Job title is any of', 'Choose values'],
  [
    'technologies',
    { field: 'company_uses', values: ['SAP ERP'] },
    'Company uses any of',
    'SAP ERP',
  ],
  [
    'a range',
    { field: 'company_size', operator: 'between', from: 200, to: 5000 },
    'Company size is between',
    '200 to 5,000 people',
  ],
  [
    'half a range',
    { field: 'company_size', operator: 'between', from: 200 },
    'Company size is between',
    'Choose values',
  ],
  [
    'a limit',
    { field: 'company_size', operator: 'over', from: 1000 },
    'Company size is over',
    '1,000 people',
  ],
  ['emptiness', { field: 'phone', operator: 'is_empty' }, 'Phone', 'is empty'],
])('says %s as a sentence', (_name, change, subject, values) => {
  expect(describeRule(rule(change), choices)).toEqual({ subject, values });
});

test('names a group by its fields', () => {
  const rules = [
    rule({ field: 'industry' }),
    rule({ field: 'company_uses' }),
    rule({ field: 'industry' }),
  ];

  expect(nameGroup({ kind: 'group', id: 'r2', match: 'any', rules })).toBe(
    'Industry or Company uses',
  );
});
