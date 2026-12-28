import { readCountry, readDomain } from '@swift-wing/shared';
import type { InnerRuleGroup, Rule, RuleGroup } from '@swift-wing/shared';
import { searchCountries } from './search-values.ts';

export type EmployeeRange = { min?: number; max?: number };
export type PeopleFilters = {
  jobTitles?: string[];
  jobTitlesExclude?: string[];
  countries?: string[];
  industries?: string[];
  industriesExclude?: string[];
  technologies?: string[];
  technologiesExclude?: string[];
  companyDomains?: string[];
  customEmployeeRange?: EmployeeRange;
};

export type PeopleOverlap = { branches: number[]; filters: PeopleFilters };
export type PeopleQuery = {
  kind: 'query';
  branches: PeopleFilters[];
  overlaps: PeopleOverlap[];
  isExact: boolean;
};
export type PeopleQueryRefusal = { kind: 'refused'; ruleId: string | null; message: string };

type ListFilter = Exclude<keyof PeopleFilters, 'customEmployeeRange'>;
type WideFilter = 'jobTitles' | 'technologies';
type Combination =
  | { kind: 'combined'; filters: PeopleFilters }
  | { kind: 'nobody' }
  | { kind: 'inexpressible'; field: WideFilter };
type Branch = { kind: 'branch'; filters: PeopleFilters } | { kind: 'nobody' } | PeopleQueryRefusal;

const maximumBranches = 3;
const intersectedFilters = ['countries', 'industries', 'companyDomains'] as const;
const wideFilters = ['jobTitles', 'technologies'] as const;
const addedFilters = ['jobTitlesExclude', 'industriesExclude', 'technologiesExclude'] as const;
const wideFieldLabels = { jobTitles: 'Job title', technologies: 'Company uses' } as const;

const filterNames: Readonly<Partial<Record<string, ListFilter>>> = {
  'job_title any_of': 'jobTitles',
  'job_title none_of': 'jobTitlesExclude',
  'country any_of': 'countries',
  'industry any_of': 'industries',
  'industry none_of': 'industriesExclude',
  'company_uses any_of': 'technologies',
  'company_uses none_of': 'technologiesExclude',
  'company_domain any_of': 'companyDomains',
};

const countryNames = new Map(
  searchCountries.map(({ name, searchName }) => [name, searchName ?? name]),
);

const valueReaders: Readonly<Partial<Record<ListFilter, (value: string) => string | undefined>>> = {
  countries: (value) => {
    const name = readCountry(value);
    return countryNames.get(name) ?? name;
  },
  industries: (value) => value.toLowerCase(),
  industriesExclude: (value) => value.toLowerCase(),
  companyDomains: readDomain,
};

function distinct(values: readonly string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLowerCase();
    const isNew = !seen.has(key);
    seen.add(key);
    return isNew;
  });
}

function hasSameValues(left: readonly string[], right: readonly string[]) {
  const keys = new Set(left.map((value) => value.toLowerCase()));
  return keys.size === right.length && right.every((value) => keys.has(value.toLowerCase()));
}

function readRange({ operator, from, to }: Rule): EmployeeRange {
  if (operator === 'between' && from !== undefined && to !== undefined) {
    return { min: from, max: to };
  }
  if (operator === 'over' && from !== undefined) {
    return { min: from + 1 };
  }
  if (operator === 'under' && to !== undefined) {
    return { max: to - 1 };
  }
  throw new Error(`A company size rule cannot use ${operator} without its numbers.`);
}

function readFilters(rule: Rule): PeopleFilters {
  if (rule.field === 'company_size') {
    return { customEmployeeRange: readRange(rule) };
  }
  const name = filterNames[`${rule.field} ${rule.operator}`];
  if (name === undefined) {
    throw new Error(`New people cannot be searched by ${rule.field} with ${rule.operator}.`);
  }
  const read = valueReaders[name] ?? ((value: string) => value);
  const values = rule.values.map(read).filter((value) => value !== undefined);
  return { [name]: distinct(values) };
}

function intersectRanges(left: EmployeeRange, right: EmployeeRange): EmployeeRange {
  const min = Math.max(left.min ?? 0, right.min ?? 0);
  const max = Math.min(left.max ?? Infinity, right.max ?? Infinity);
  return { ...(min > 0 ? { min } : {}), ...(max < Infinity ? { max } : {}) };
}

function intersect(first?: readonly string[], second?: readonly string[]) {
  if (first === undefined || second === undefined) {
    const values = first ?? second;
    return values === undefined ? undefined : [...values];
  }
  const keys = new Set(second.map((value) => value.toLowerCase()));
  return first.filter((value) => keys.has(value.toLowerCase()));
}

function combineLists(left: PeopleFilters, right: PeopleFilters) {
  const combined: PeopleFilters = {};
  for (const name of intersectedFilters) {
    const values = intersect(left[name], right[name]);
    if (values !== undefined) {
      combined[name] = values;
    }
  }
  for (const name of addedFilters) {
    const values = distinct([...(left[name] ?? []), ...(right[name] ?? [])]);
    if (values.length > 0) {
      combined[name] = values;
    }
  }
  return combined;
}

function findConflict(left: PeopleFilters, right: PeopleFilters) {
  return wideFilters.find((name) => {
    const [first, second] = [left[name], right[name]];
    return first !== undefined && second !== undefined && !hasSameValues(first, second);
  });
}

function matchesNobody({ customEmployeeRange: range, ...filters }: PeopleFilters) {
  return (
    [...intersectedFilters, ...wideFilters].some((name) => filters[name]?.length === 0) ||
    (range !== undefined && (range.min ?? 0) > (range.max ?? Infinity))
  );
}

function combineFilters(left: PeopleFilters, right: PeopleFilters): Combination {
  const filters = combineLists(left, right);
  if (left.customEmployeeRange !== undefined || right.customEmployeeRange !== undefined) {
    filters.customEmployeeRange = intersectRanges(
      left.customEmployeeRange ?? {},
      right.customEmployeeRange ?? {},
    );
  }
  for (const name of wideFilters) {
    const values = left[name] ?? right[name];
    if (values !== undefined) {
      filters[name] = values;
    }
  }
  if (matchesNobody(filters)) {
    return { kind: 'nobody' };
  }
  const field = findConflict(left, right);
  return field === undefined ? { kind: 'combined', filters } : { kind: 'inexpressible', field };
}

function mergeAlternatives(rules: readonly Rule[]) {
  const merged = new Map<string, Rule>();
  for (const rule of rules) {
    const key = rule.operator === 'any_of' ? rule.field : `rule ${rule.id}`;
    const earlier = merged.get(key);
    merged.set(
      key,
      earlier === undefined ? rule : { ...earlier, values: [...earlier.values, ...rule.values] },
    );
  }
  return [...merged.values()];
}

function expandInnerGroup({ match, rules }: InnerRuleGroup): Rule[][] {
  return match === 'all' ? [rules] : mergeAlternatives(rules).map((rule) => [rule]);
}

function isAlternativeList({ match, rules }: InnerRuleGroup) {
  return match === 'any' || rules.length === 1;
}

function expandAny({ rules }: RuleGroup): Rule[][] {
  const alternatives = rules.flatMap((item) => {
    if (item.kind === 'rule') {
      return [item];
    }
    return isAlternativeList(item) ? item.rules : [];
  });
  const combined = rules.flatMap((item) =>
    item.kind === 'group' && !isAlternativeList(item) ? [item.rules] : [],
  );
  return [...mergeAlternatives(alternatives).map((rule) => [rule]), ...combined];
}

function expandAll({ rules }: RuleGroup): Rule[][] {
  return rules.reduce<Rule[][]>(
    (branches, item) => {
      const alternatives = item.kind === 'rule' ? [[item]] : expandInnerGroup(item);
      return branches.flatMap((branch) => alternatives.map((added) => [...branch, ...added]));
    },
    [[]],
  );
}

function expand(group: RuleGroup) {
  return group.match === 'any' ? expandAny(group) : expandAll(group);
}

function refuseSecondUse(ruleId: string, field: WideFilter): PeopleQueryRefusal {
  return {
    kind: 'refused',
    ruleId,
    message: `${wideFieldLabels[field]} is already used here. Add these values to that rule.`,
  };
}

function buildBranch(rules: readonly Rule[]): Branch {
  let filters: PeopleFilters = {};
  let refusal: PeopleQueryRefusal | undefined;
  for (const rule of rules) {
    const added = readFilters(rule);
    const combination = combineFilters(filters, added);
    if (combination.kind === 'nobody') {
      return combination;
    }
    if (combination.kind === 'combined') {
      filters = combination.filters;
    } else {
      refusal ??= refuseSecondUse(rule.id, combination.field);
    }
  }
  return refusal ?? { kind: 'branch', filters };
}

function findOverlaps(branches: readonly PeopleFilters[]) {
  const overlaps: PeopleOverlap[] = [];
  let isExact = true;
  const pairs = [
    [0, 1],
    [0, 2],
    [1, 2],
    [0, 1, 2],
  ].filter((indexes) => indexes.every((index) => index < branches.length));
  for (const indexes of pairs) {
    const combination = indexes.reduce<Combination>(
      (combined, index) =>
        combined.kind === 'combined'
          ? combineFilters(combined.filters, branches[index] ?? {})
          : combined,
      { kind: 'combined', filters: {} },
    );
    if (combination.kind === 'combined') {
      overlaps.push({ branches: indexes, filters: combination.filters });
    }
    isExact &&= combination.kind !== 'inexpressible';
  }
  return { overlaps, isExact };
}

export function compilePeopleQuery(rules: RuleGroup): PeopleQuery | PeopleQueryRefusal {
  const branches = new Map<string, PeopleFilters>();
  for (const expanded of expand(rules)) {
    const branch = buildBranch(expanded);
    if (branch.kind === 'refused') {
      return branch;
    }
    if (branch.kind === 'branch') {
      branches.set(JSON.stringify(branch.filters), branch.filters);
    }
  }
  if (branches.size > maximumBranches) {
    return {
      kind: 'refused',
      ruleId: null,
      message: 'This search has too many alternatives. Take a rule out of an “any” group.',
    };
  }
  const filters = [...branches.values()];
  return { kind: 'query', branches: filters, ...findOverlaps(filters) };
}

export function findOnlyCountry({ countries = [] }: PeopleFilters) {
  const [country] = countries;
  return country !== undefined && countries.length === 1 ? readCountry(country) : null;
}

export function combinePeopleCounts(
  query: PeopleQuery,
  branchCounts: readonly number[],
  overlapCounts: readonly number[],
) {
  if (
    branchCounts.length !== query.branches.length ||
    overlapCounts.length !== query.overlaps.length
  ) {
    throw new Error('Every branch and every overlap needs its count.');
  }
  const overlapping = query.overlaps.reduce(
    (total, { branches }, index) =>
      total + (branches.length === 2 ? -1 : 1) * (overlapCounts[index] ?? 0),
    0,
  );
  return Math.max(
    0,
    branchCounts.reduce((total, count) => total + count, overlapping),
  );
}
