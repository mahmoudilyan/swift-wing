import { holdsNumbers, readFilterNumber } from '@swift-wing/shared';
import type {
  LeadFilter,
  LeadFilterOperator,
  LeadFilterStatus,
  LeadView,
  ListColumn,
} from '@swift-wing/shared';

export type DraftRule = { id: number; key: number; operator: LeadFilterOperator; value: string };

export const operatorLabels: Record<LeadFilterOperator, string> = {
  contains: 'contains',
  equals: 'is',
  more_than: 'more than',
  less_than: 'less than',
  is_empty: 'is empty',
  is_not_empty: 'is not empty',
  status_is: 'status is',
};

const letterOrder = {
  asc: { label: 'A to Z', action: 'Sort A to Z' },
  desc: { label: 'Z to A', action: 'Sort Z to A' },
} as const;
const numberOrder = {
  asc: { label: 'Smallest first', action: 'Sort smallest first' },
  desc: { label: 'Largest first', action: 'Sort largest first' },
} as const;

export function describeOrder(field: ListColumn['field']) {
  return holdsNumbers(field) ? numberOrder : letterOrder;
}

export const statusLabels: Record<LeadFilterStatus, string> = {
  found: 'Found',
  no_match: 'No match',
  failed: 'Failed',
  not_run: 'Not run',
  typed: 'Filled in without a lookup',
};

type RuleColumn = Pick<ListColumn, 'field' | 'kind'>;
const numberOperators: readonly LeadFilterOperator[] = ['more_than', 'less_than'];

export function listOperators({ field, kind }: RuleColumn): readonly LeadFilterOperator[] {
  return [
    ...(holdsNumbers(field) ? numberOperators : []),
    'contains',
    'equals',
    'is_empty',
    'is_not_empty',
    ...(kind === 'waterfall' ? (['status_is'] as const) : []),
  ];
}

export function startRule(id: number, column: Pick<ListColumn, 'key'> & RuleColumn): DraftRule {
  return { id, key: column.key, operator: listOperators(column)[0] ?? 'contains', value: '' };
}

export function describeValueProblem({ operator, value }: DraftRule) {
  const isWrong =
    numberOperators.includes(operator) &&
    value.trim() !== '' &&
    readFilterNumber(value) === undefined;
  return isWrong ? 'Enter a number.' : undefined;
}

export function needsValue(operator: LeadFilterOperator) {
  return operator !== 'is_empty' && operator !== 'is_not_empty';
}

function isWhole(rule: DraftRule) {
  const isFilled = !needsValue(rule.operator) || rule.value.trim() !== '';
  return isFilled && describeValueProblem(rule) === undefined;
}

export function changeOperator(rule: DraftRule, operator: LeadFilterOperator): DraftRule {
  const keepsValue =
    needsValue(operator) && (operator === 'status_is') === (rule.operator === 'status_is');
  const value = operator === 'status_is' ? 'found' : '';
  return { ...rule, operator, value: keepsValue ? rule.value : value };
}

export function changeColumn(rule: DraftRule, column: Pick<ListColumn, 'key'> & RuleColumn) {
  const changed = { ...rule, key: column.key };
  return listOperators(column).includes(rule.operator)
    ? changed
    : changeOperator(changed, 'contains');
}

export function readRules(filters: readonly LeadFilter[]): DraftRule[] {
  return filters.map((filter, id) => ({ id, ...filter }));
}

export function writeRules(rules: readonly DraftRule[]): LeadFilter[] {
  return rules.filter(isWhole).map(({ key, operator, value }) => ({
    key,
    operator,
    value: needsValue(operator) ? value : '',
  }));
}

export function dropColumn({ filters, sort, ...view }: LeadView, key: number): LeadView {
  return {
    ...view,
    filters: filters.filter((filter) => filter.key !== key),
    sort: sort?.key === key ? null : sort,
  };
}
