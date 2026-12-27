import { peopleRulesSchema } from '@swift-wing/shared';
import type { Rule, RuleGroup } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { samplePeople } from '../src/fake-treg/index.ts';
import type { SamplePerson } from '../src/fake-treg/index.ts';
import { combinePeopleCounts, compilePeopleQuery } from '../src/index.ts';
import type { PeopleQuery } from '../src/index.ts';
import { openTestClient, readFound } from './open-test-client.ts';

type Item = RuleGroup['rules'][number];

let nextId = 0;
const id = () => {
  nextId += 1;
  return `r${nextId}`;
};
const rule = (field: Rule['field'], operator: Rule['operator'], ...values: string[]): Rule => ({
  kind: 'rule',
  id: id(),
  field,
  operator,
  values,
});
const size = (operator: Rule['operator'], bounds: { from?: number; to?: number }): Rule => ({
  ...rule('company_size', operator),
  ...bounds,
});
const all = (...rules: Item[]): RuleGroup => ({ kind: 'group', id: id(), match: 'all', rules });
const any = (...rules: Item[]): RuleGroup => ({ kind: 'group', id: id(), match: 'any', rules });
const inner = (match: 'all' | 'any', ...rules: Rule[]) =>
  ({ kind: 'group', id: id(), match, rules }) as const;

function compile(rules: RuleGroup): PeopleQuery {
  const query = compilePeopleQuery(peopleRulesSchema.parse(rules));
  if (query.kind === 'refused') {
    throw new Error(query.message);
  }
  return query;
}

test('sends every rule under its own filter', () => {
  const rules = all(
    rule('job_title', 'any_of', 'Head of Sales', 'head of sales', 'CEO'),
    rule('job_title', 'none_of', 'Assistant'),
    rule('country', 'any_of', 'germany', 'US'),
    rule('industry', 'any_of', 'Packaging & Containers'),
    rule('industry', 'none_of', 'Retail'),
    rule('company_uses', 'any_of', 'SAP ERP'),
    rule('company_uses', 'none_of', 'Jira'),
    rule('company_domain', 'any_of', 'https://www.ACME.example/', 'acme'),
    size('between', { from: 200, to: 5000 }),
  );

  expect(compile(rules)).toEqual({
    kind: 'query',
    branches: [
      {
        jobTitles: ['Head of Sales', 'CEO'],
        jobTitlesExclude: ['Assistant'],
        countries: ['Germany', 'United States'],
        industries: ['packaging & containers'],
        industriesExclude: ['retail'],
        technologies: ['SAP ERP'],
        technologiesExclude: ['Jira'],
        companyDomains: ['acme.example'],
        customEmployeeRange: { min: 200, max: 5000 },
      },
    ],
    overlaps: [],
    isExact: true,
  });
});

test('turns over and under into inclusive limits', () => {
  expect(compile(all(size('over', { from: 200 }))).branches).toEqual([
    { customEmployeeRange: { min: 201 } },
  ]);
  expect(compile(all(size('under', { to: 200 }))).branches).toEqual([
    { customEmployeeRange: { max: 199 } },
  ]);
});

test('joins alternatives on the same field into one search', () => {
  const rules = any(
    rule('country', 'any_of', 'Germany'),
    rule('country', 'any_of', 'Austria', 'germany'),
    inner('any', rule('country', 'any_of', 'Spain')),
    inner('all', rule('country', 'any_of', 'France')),
  );

  expect(compile(rules).branches).toEqual([
    { countries: ['Germany', 'Austria', 'Spain', 'France'] },
  ]);
});

test('takes what rules of one alternative have in common', () => {
  const rules = all(
    rule('country', 'any_of', 'Germany', 'Austria'),
    rule('country', 'any_of', 'Austria', 'Spain'),
    rule('industry', 'none_of', 'retail'),
    rule('industry', 'none_of', 'Retail', 'chemicals'),
    size('over', { from: 99 }),
    size('under', { to: 501 }),
  );

  expect(compile(rules).branches).toEqual([
    {
      countries: ['Austria'],
      industriesExclude: ['retail', 'chemicals'],
      customEmployeeRange: { min: 100, max: 500 },
    },
  ]);
});

test('drops an alternative that matches nobody', () => {
  const rules = all(
    rule('country', 'any_of', 'Germany'),
    inner('any', rule('country', 'any_of', 'Spain'), rule('industry', 'any_of', 'retail')),
  );

  expect(compile(rules).branches).toEqual([{ countries: ['Germany'], industries: ['retail'] }]);
  expect(compile(all(size('over', { from: 500 }), size('under', { to: 100 }))).branches).toEqual(
    [],
  );
  expect(compile(all(rule('company_domain', 'any_of', 'acme'))).branches).toEqual([]);
});

test('refuses a second job title or technology rule on that rule', () => {
  const second = rule('job_title', 'any_of', 'CEO');
  const technology = rule('company_uses', 'any_of', 'Jira');

  expect(compilePeopleQuery(all(rule('job_title', 'any_of', 'Head of Sales'), second))).toEqual({
    kind: 'refused',
    ruleId: second.id,
    message: 'Job title is already used here. Add these values to that rule.',
  });
  expect(
    compilePeopleQuery(all(rule('company_uses', 'any_of', 'Slack'), inner('all', technology))),
  ).toEqual({
    kind: 'refused',
    ruleId: technology.id,
    message: 'Company uses is already used here. Add these values to that rule.',
  });
});

test('refuses more than three alternatives', () => {
  const rules = any(
    rule('country', 'any_of', 'Germany'),
    rule('industry', 'any_of', 'retail'),
    rule('company_uses', 'any_of', 'Jira'),
    size('over', { from: 100 }),
  );

  expect(compilePeopleQuery(rules)).toEqual({
    kind: 'refused',
    ruleId: null,
    message: 'This search has too many alternatives. Take a rule out of an “any” group.',
  });
});

test('says when an overlap cannot be counted', () => {
  const rules = any(
    inner('all', rule('job_title', 'any_of', 'CEO'), rule('country', 'any_of', 'Germany')),
    inner('all', rule('job_title', 'any_of', 'Manager'), rule('industry', 'any_of', 'retail')),
  );

  expect(compile(rules)).toMatchObject({ overlaps: [], isExact: false });
});

const matchers: Partial<Record<Rule['field'], (person: SamplePerson, value: string) => boolean>> = {
  job_title: ({ title }, value) => title.toLowerCase().includes(value.toLowerCase()),
  country: ({ company, country }, value) => country === value || company.country === value,
  industry: ({ company }, value) => company.industry === value.toLowerCase(),
  company_uses: ({ company }, value) => company.technologies.includes(value),
  company_domain: ({ company }, value) => company.domain === value,
};

function matchesRule(person: SamplePerson, { field, from, operator, to, values }: Rule) {
  if (field === 'company_size') {
    const { size: employees } = person.company;
    const isBetween = employees >= (from ?? 0) && employees <= (to ?? Infinity);
    return isBetween && (operator === 'between' || (employees !== from && employees !== to));
  }
  const isListed = values.some((value) => matchers[field]?.(person, value) === true);
  return isListed === (operator === 'any_of');
}

function matchesGroup(
  person: SamplePerson,
  { match, rules }: Pick<RuleGroup, 'match' | 'rules'>,
): boolean {
  const test = (item: Item) =>
    item.kind === 'rule' ? matchesRule(person, item) : matchesGroup(person, item);
  return match === 'all' ? rules.every(test) : rules.some(test);
}

const searches = [
  all(rule('job_title', 'any_of', 'Sales'), rule('country', 'any_of', 'Germany', 'Austria')),
  all(rule('job_title', 'none_of', 'Manager'), size('between', { from: 180, to: 5000 })),
  any(rule('country', 'any_of', 'Germany'), rule('industry', 'any_of', 'Retail')),
  any(
    rule('country', 'any_of', 'France'),
    rule('company_uses', 'any_of', 'Slack', 'Jira'),
    size('over', { from: 4800 }),
  ),
  all(
    rule('job_title', 'any_of', 'Head of', 'Director'),
    inner('any', rule('industry', 'any_of', 'machinery'), rule('company_uses', 'none_of', 'Slack')),
  ),
  any(
    inner('all', rule('country', 'any_of', 'Spain'), size('under', { to: 180 })),
    inner('all', rule('country', 'any_of', 'Germany'), rule('industry', 'none_of', 'retail')),
    rule('company_domain', 'any_of', 'amber-analytics.example'),
  ),
  all(
    inner('any', rule('country', 'any_of', 'Germany'), rule('country', 'any_of', 'Sweden')),
    inner('any', rule('industry', 'any_of', 'retail', 'chemicals'), size('over', { from: 1000 })),
  ),
  any(rule('job_title', 'any_of', 'CEO'), rule('job_title', 'none_of', 'Manager')),
];

test.each(searches.map((rules, index) => [index, rules] as const))(
  'counts search %d like a look at every person',
  async (_, rules) => {
    const { client } = openTestClient();
    const query = compile(rules);
    const count = async (filters: PeopleQuery['branches'][number]) =>
      readFound(await client.countPeople({ workspaceId: 'workspace-1', filters }));
    const branchCounts = await Promise.all(query.branches.map(count));
    const overlapCounts = await Promise.all(query.overlaps.map(({ filters }) => count(filters)));
    const expected = samplePeople.filter((person) => matchesGroup(person, rules)).length;

    expect(query.isExact).toBe(true);
    expect(expected).toBeGreaterThan(0);
    expect(combinePeopleCounts(query, branchCounts, overlapCounts)).toBe(expected);
  },
);

test('refuses to combine an incomplete set of counts', () => {
  expect(() => combinePeopleCounts(compile(all(size('over', { from: 1 }))), [], [])).toThrow(
    'count',
  );
});
