import { listRules, readDomain } from '@swift-wing/shared';
import type { Rule, RuleGroup } from '@swift-wing/shared';
import { compilePeopleQuery } from './people-query.ts';
import type {
  EmployeeRange,
  PeopleFilters,
  PeopleQuery,
  PeopleQueryRefusal,
} from './people-query.ts';
import { searchCountries } from './search-values.ts';

export type ToolQuestion = {
  tools: string[];
  countryCodes: string[];
  domains: string[];
  employees: EmployeeRange;
};
export type PeoplePlan =
  | PeopleQueryRefusal
  | { kind: 'people'; query: PeopleQuery }
  | { kind: 'through_companies'; ruleId: string; question: ToolQuestion; query: PeopleQuery };

const everyone: PeopleQuery = { kind: 'query', branches: [{}], overlaps: [], isExact: true };
const codesByName = new Map(
  searchCountries.map(({ code, name, searchName }) => [(searchName ?? name).toLowerCase(), code]),
);

function isToolRule({ field, operator }: Rule) {
  return field === 'company_uses' && operator === 'any_of';
}

function takeOutRule(group: RuleGroup, id: string): RuleGroup {
  return {
    ...group,
    rules: group.rules.filter((item) =>
      item.kind === 'rule' ? item.id !== id : item.rules.every((rule) => rule.id !== id),
    ),
  };
}

function countsForEveryone({ match, rules }: RuleGroup, id: string) {
  return rules.some((item) => {
    const isFound =
      item.kind === 'rule'
        ? item.id === id
        : item.rules.length === 1 && item.rules.some((rule) => rule.id === id);
    return isFound && (match === 'all' || rules.length === 1);
  });
}

function unite(branches: readonly PeopleFilters[], name: 'companyDomains' | 'countries') {
  const lists = branches.map((filters) => filters[name]);
  return lists.some((list) => list === undefined)
    ? []
    : [...new Set(lists.flatMap((list) => list ?? []))];
}

function uniteRanges(branches: readonly PeopleFilters[]): EmployeeRange {
  const ranges = branches.map(({ customEmployeeRange }) => customEmployeeRange ?? {});
  const min = Math.min(...ranges.map((range) => range.min ?? 0));
  const max = Math.max(...ranges.map((range) => range.max ?? Infinity));
  return { ...(min > 0 ? { min } : {}), ...(max < Infinity ? { max } : {}) };
}

function askForCompanies(tools: readonly string[], { branches }: PeopleQuery): ToolQuestion {
  const codes = unite(branches, 'countries').flatMap(
    (name) => codesByName.get(name.toLowerCase()) ?? [],
  );
  return {
    tools: [...new Set(tools)],
    countryCodes: codes.toSorted(),
    domains: unite(branches, 'companyDomains').toSorted(),
    employees: uniteRanges(branches),
  };
}

function refuse(ruleId: string, message: string): PeopleQueryRefusal {
  return { kind: 'refused', ruleId, message };
}

export function planPeople(rules: RuleGroup): PeoplePlan {
  const [rule, second] = listRules(rules).flatMap((item) =>
    isToolRule(item.rule) ? [item.rule] : [],
  );
  if (rule === undefined) {
    const query = compilePeopleQuery(rules);
    return query.kind === 'refused' ? query : { kind: 'people', query };
  }
  if (second !== undefined) {
    return refuse(second.id, 'Company uses is already used here. Add these values to that rule.');
  }
  if (!countsForEveryone(rules, rule.id)) {
    return refuse(
      rule.id,
      'Company uses has to count for everyone. Put it outside the “any” group.',
    );
  }
  const others = takeOutRule(rules, rule.id);
  const query = others.rules.length === 0 ? everyone : compilePeopleQuery(others);
  return query.kind === 'refused'
    ? query
    : {
        kind: 'through_companies',
        ruleId: rule.id,
        question: askForCompanies(rule.values, query),
        query,
      };
}

export function narrowToCompanies(
  filters: PeopleFilters,
  found: readonly string[],
): PeopleFilters | undefined {
  const { companyDomains } = filters;
  const wanted = companyDomains === undefined ? null : new Set(companyDomains.map(readDomain));
  const domains = found.filter((domain) => wanted === null || wanted.has(domain));
  return domains.length === 0 ? undefined : { ...filters, companyDomains: domains };
}
