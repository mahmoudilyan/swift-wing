import type { Rule, RuleGroup } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { narrowToCompanies, planPeople, readToolPageSize } from '../src/index.ts';

type Item = RuleGroup['rules'][number];

function rule(id: string, field: Rule['field'], ...values: string[]): Rule {
  return { kind: 'rule', id, field, operator: 'any_of', values };
}

function group(match: RuleGroup['match'], ...rules: Item[]): RuleGroup {
  return { kind: 'group', id: 'top', match, rules };
}

function inner(match: RuleGroup['match'], ...rules: Rule[]): Item {
  return { kind: 'group', id: 'inner', match, rules };
}

const clay = rule('tool', 'company_uses', 'Clay');
const sales = rule('title', 'job_title', 'Head of Sales');
const size: Rule = {
  ...rule('size', 'company_size'),
  operator: 'between',
  from: 50,
  to: 500,
};

test('searches people directly when no tool is asked for', () => {
  const without = { ...clay, operator: 'none_of' as const };

  expect(planPeople(group('all', sales)).kind).toBe('people');
  expect(planPeople(group('all', sales, without))).toMatchObject({
    kind: 'people',
    query: { branches: [{ technologiesExclude: ['Clay'] }] },
  });
});

test('asks for the companies first, in the same countries and of the same size', () => {
  const places = rule('country', 'country', 'United Arab Emirates', 'Saudi Arabia');
  const domains = rule('domain', 'company_domain', 'https://www.beta.example', 'acme.example');

  expect(planPeople(group('all', clay, sales, places, size, domains))).toEqual({
    kind: 'through_companies',
    ruleId: 'tool',
    question: {
      tools: ['Clay'],
      countryCodes: ['AE', 'SA'],
      domains: ['acme.example', 'beta.example'],
      employees: { min: 50, max: 500 },
    },
    query: {
      kind: 'query',
      branches: [
        {
          jobTitles: ['Head of Sales'],
          countries: ['United Arab Emirates', 'Saudi Arabia'],
          companyDomains: ['beta.example', 'acme.example'],
          customEmployeeRange: { min: 50, max: 500 },
        },
      ],
      overlaps: [],
      isExact: true,
    },
  });
});

test('finds everyone at the companies when the tool is the only rule', () => {
  for (const rules of [group('all', clay), group('any', clay), group('all', inner('any', clay))]) {
    expect(planPeople(rules)).toMatchObject({
      kind: 'through_companies',
      question: { tools: ['Clay'], countryCodes: [], domains: [], employees: {} },
      query: { branches: [{}] },
    });
  }
});

test('narrows the companies only as far as every alternative allows', () => {
  const egypt = inner('all', rule('a', 'country', 'Egypt'), { ...size, id: 'b' });
  const qatar = inner('all', rule('c', 'country', 'Qatar'), {
    ...size,
    id: 'd',
    from: 10,
    to: 90,
  });
  const either = inner('any', rule('e', 'country', 'Egypt'), rule('f', 'job_title', 'CEO'));

  expect(planPeople(group('all', clay, egypt, qatar))).toMatchObject({
    kind: 'through_companies',
  });
  expect(planPeople(group('all', clay, either))).toMatchObject({
    question: { countryCodes: [] },
    query: { branches: [{ countries: ['Egypt'] }, { jobTitles: ['CEO'] }] },
  });
});

test.each([
  [group('any', clay, sales), 'tool', 'Company uses has to count for everyone.'],
  [group('all', sales, inner('any', clay, size)), 'tool', 'Put it outside the “any” group.'],
  [
    group('all', clay, rule('second', 'company_uses', 'Notion')),
    'second',
    'Company uses is already used here.',
  ],
])('refuses a tool that cannot narrow everyone: %#', (rules, ruleId, message) => {
  const plan = planPeople(rules);

  expect(plan).toMatchObject({ kind: 'refused', ruleId });
  expect(plan.kind === 'refused' && plan.message).toContain(message);
});

test('looks only at the found companies that the other rules allow', () => {
  const filters = { jobTitles: ['CEO'], companyDomains: ['acme.example', 'beta.example'] };

  expect(narrowToCompanies({ jobTitles: ['CEO'] }, ['acme.example'])).toEqual({
    jobTitles: ['CEO'],
    companyDomains: ['acme.example'],
  });
  expect(narrowToCompanies(filters, ['beta.example', 'other.example'])).toEqual({
    jobTitles: ['CEO'],
    companyDomains: ['beta.example'],
  });
  expect(narrowToCompanies(filters, ['other.example'])).toBeUndefined();
  expect(narrowToCompanies({}, [])).toBeUndefined();
});

test.each([
  [1, 1],
  [7, 7],
  [20, 10],
  [26, 2],
  [27, 9],
  [113, 1],
  [1000, 10],
])('for %i companies it reads pages of %i, and never more than were asked for', (limit, size) => {
  expect(readToolPageSize(limit)).toBe(size);
});
