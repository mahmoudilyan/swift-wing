import { expect, test } from 'vitest';
import {
  findLeadRuleProblems,
  groupSchema,
  leadRuleOperators,
  leadRulesSchema,
  peopleRuleOperators,
  peopleRulesSchema,
  ruleFields,
  ruleOperators,
} from './list-rules.ts';
import type { InnerRuleGroup, Rule, RuleField, RuleGroup, RuleOperator } from './list-rules.ts';

let nextId = 0;

function createId() {
  nextId += 1;
  return `r${nextId}`;
}

function rule(change: Partial<Rule> = {}): Rule {
  return {
    kind: 'rule',
    id: createId(),
    field: 'job_title',
    operator: 'any_of',
    values: ['CFO'],
    ...change,
  };
}

function innerGroup(...rules: Rule[]): InnerRuleGroup {
  return { kind: 'group', id: createId(), match: 'any', rules };
}

function group(...rules: RuleGroup['rules']): RuleGroup {
  return { kind: 'group', id: createId(), match: 'all', rules };
}

const valuesByField: Partial<Record<RuleField, string>> = {
  country: 'Germany',
  list: '0193b4c0-0000-7000-8000-000000000001',
  work_email: 'verified',
};

function completeRule(field: RuleField, operator: RuleOperator) {
  return rule({ field, operator, values: [valuesByField[field] ?? 'a'], from: 10, to: 20 });
}

function messagesOf(rules: RuleGroup) {
  return findLeadRuleProblems(rules).map(({ message }) => message);
}

test.each([
  ['people', peopleRulesSchema, peopleRuleOperators],
  ['leads', leadRulesSchema, leadRuleOperators],
] as const)('allows exactly the listed operators for %s', (_, schema, operators) => {
  for (const field of ruleFields) {
    const allowed = ruleOperators.filter(
      (operator) => schema.safeParse(group(completeRule(field, operator))).success,
    );
    expect([field, allowed]).toEqual([
      field,
      ruleOperators.filter((operator) => operators[field].includes(operator)),
    ]);
  }
});

test('keeps a stored definition unchanged', () => {
  const rules = group(rule(), innerGroup(rule(), rule({ field: 'country', values: ['Germany'] })));

  expect(peopleRulesSchema.parse(structuredClone(rules))).toEqual(rules);
});

test('refuses a group in a group', () => {
  const nested = { ...group(), rules: [{ ...innerGroup(), rules: [innerGroup(rule())] }] };

  expect(groupSchema.safeParse(nested).success).toBe(false);
});

test('refuses 21 rules, 11 rules in a group, 6 groups and 26 values', () => {
  const rules = (count: number) => Array.from({ length: count }, () => rule());

  expect(messagesOf(group(...rules(20)))).toEqual([]);
  expect(messagesOf(group(...rules(21)))).toEqual(['Use at most 20 rules.']);
  expect(messagesOf(group(innerGroup(...rules(11))))).toEqual(['Use at most 10 rules in a group.']);
  expect(messagesOf(group(...Array.from({ length: 6 }, () => innerGroup(rule()))))).toEqual([
    'Use at most 5 groups.',
  ]);
  expect(
    leadRulesSchema.safeParse(group(rule({ values: Array.from({ length: 26 }, String) }))).success,
  ).toBe(false);
});

test('refuses no rules and an empty group', () => {
  expect(messagesOf(group())).toEqual(['Add at least one rule.']);
  expect(messagesOf(group(rule(), innerGroup()))).toEqual(['Add at least one rule.']);
});

test('refuses a repeated ID', () => {
  const repeated = rule();

  expect(messagesOf(group(repeated, innerGroup(rule({ id: repeated.id }))))).toEqual([
    'Every rule needs its own ID.',
  ]);
  expect(messagesOf(group(repeated, repeated))).toEqual(['Every rule needs its own ID.']);
});

test.each([
  [{ operator: 'any_of', values: [] }, ['values'], 'Add at least one value.'],
  [{ operator: 'between', to: 5 }, ['from'], 'Enter a number.'],
  [{ operator: 'between', from: 5 }, ['to'], 'Enter a number.'],
  [
    { operator: 'between', from: 6, to: 5 },
    ['to'],
    'Enter a number that is not below the first one.',
  ],
  [{ operator: 'over' }, ['from'], 'Enter a number.'],
  [{ operator: 'under', to: 1 }, ['to'], 'Enter at least 2.'],
] as const)('explains what is wrong with %j', (change, path, message) => {
  const isSize = change.operator !== 'any_of';
  const { values, ...rest } = { values: [], ...change };
  const broken = rule({ field: isSize ? 'company_size' : 'name', ...rest, values: [...values] });

  expect(findLeadRuleProblems(group(rule(), innerGroup(broken)))).toEqual([
    { path: ['rules', 1, 'rules', 0, ...path], message },
  ]);
});

test('needs no value to ask for an empty field, or for a size range', () => {
  const rules = group(
    rule({ operator: 'is_empty', values: [] }),
    rule({ field: 'company_size', operator: 'between', values: [], from: 5, to: 5 }),
  );

  expect(messagesOf(rules)).toEqual([]);
});

test('accepts only values that can match', () => {
  const problem = ['Choose a value from the list.'];
  const unknownCountry = rule({ field: 'country', values: ['Germany', 'Narnia'] });

  expect(
    messagesOf(group(rule({ field: 'work_email', operator: 'is', values: ['maybe'] }))),
  ).toEqual(problem);
  expect(messagesOf(group(rule({ field: 'list', operator: 'is', values: ['Leads'] })))).toEqual(
    problem,
  );
  expect(messagesOf(group(unknownCountry))).toEqual([]);
  expect(peopleRulesSchema.safeParse(group(unknownCountry)).error?.issues).toMatchObject([
    { path: ['rules', 0, 'values', 1], message: problem[0] },
  ]);
});

test('saved searches can ask for the agreement to ads, and the people search does not offer it', () => {
  expect(peopleRuleOperators.agreed_to_ads_on).toEqual([]);
  expect(peopleRuleOperators.ads_agreement).toEqual([]);
  expect(leadRuleOperators.agreed_to_ads_on).toEqual(['is_empty', 'is_not_empty']);
  expect(leadRuleOperators.ads_agreement).toContain('contains');
});
