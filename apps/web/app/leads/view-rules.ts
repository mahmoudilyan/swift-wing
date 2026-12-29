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
  is_empty: 'is empty',
  is_not_empty: 'is not empty',
  status_is: 'status is',
};

export const statusLabels: Record<LeadFilterStatus, string> = {
  found: 'Found',
  no_match: 'No match',
  failed: 'Failed',
  not_run: 'Not run',
  typed: 'Filled in without a lookup',
};

const importedOperators = ['contains', 'equals', 'is_empty', 'is_not_empty'] as const;
const enrichedOperators = [...importedOperators, 'status_is'] as const;

export function listOperators({ kind }: Pick<ListColumn, 'kind'>): readonly LeadFilterOperator[] {
  return kind === 'waterfall' ? enrichedOperators : importedOperators;
}

export function needsValue(operator: LeadFilterOperator) {
  return operator !== 'is_empty' && operator !== 'is_not_empty';
}

function isWhole({ operator, value }: Pick<DraftRule, 'operator' | 'value'>) {
  return !needsValue(operator) || value.trim() !== '';
}

export function changeOperator(rule: DraftRule, operator: LeadFilterOperator): DraftRule {
  const keepsValue =
    needsValue(operator) && (operator === 'status_is') === (rule.operator === 'status_is');
  const value = operator === 'status_is' ? 'found' : '';
  return { ...rule, operator, value: keepsValue ? rule.value : value };
}

export function changeColumn(rule: DraftRule, column: Pick<ListColumn, 'key' | 'kind'>) {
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
