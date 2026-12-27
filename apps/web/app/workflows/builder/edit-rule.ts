import type { FieldReference, WorkflowRule } from '@swift-wing/shared';

type Operator = WorkflowRule['operator'];
type RuleValue = WorkflowRule['value'];
type RuleState = Extract<RuleValue, { kind: 'state' }>['state'];

const textOperators = [
  { value: 'is', label: 'is' },
  { value: 'is_not', label: 'is not' },
  { value: 'contains', label: 'contains' },
  { value: 'does_not_contain', label: 'does not contain' },
] as const;
const sizeOperators = [
  { value: 'is_over', label: 'is over' },
  { value: 'is_under', label: 'is under' },
] as const;

const allOperators = [...textOperators, ...sizeOperators];

function isField({ field: reference }: Pick<WorkflowRule, 'field'>, field: string) {
  return reference.kind === 'field' && reference.field === field;
}

export function listOperators(rule: Pick<WorkflowRule, 'field'>) {
  return isField(rule, 'company_size') ? allOperators : textOperators;
}

export function comparesSize(operator: Operator) {
  return operator === 'is_over' || operator === 'is_under';
}

export function listStates({ field, operator }: Pick<WorkflowRule, 'field' | 'operator'>) {
  if (operator !== 'is' && operator !== 'is_not') {
    return [];
  }
  const states: { value: RuleState; label: string }[] = isField({ field }, 'work_email')
    ? [
        { value: 'verified', label: 'Verified' },
        { value: 'not_verified', label: 'Not verified' },
      ]
    : [];
  return [...states, { value: 'empty' as const, label: 'Empty' }];
}

function fitValue({ field, operator, value }: WorkflowRule): RuleValue {
  if (comparesSize(operator)) {
    return value.kind === 'number' ? value : { kind: 'number', number: null };
  }
  const isStateGone =
    value.kind === 'state' &&
    !listStates({ field, operator }).some((state) => state.value === value.state);
  return value.kind === 'number' || isStateGone ? { kind: 'text', texts: [] } : value;
}

export function changeRuleField(rule: WorkflowRule, field: FieldReference): WorkflowRule {
  const isKnown = listOperators({ field }).some(({ value }) => value === rule.operator);
  const next: WorkflowRule = { ...rule, field, operator: isKnown ? rule.operator : 'is' };
  return { ...next, value: fitValue(next) };
}

export function changeRuleOperator(rule: WorkflowRule, wanted: string): WorkflowRule {
  const operator = allOperators.find(({ value }) => value === wanted)?.value ?? rule.operator;
  const next = { ...rule, operator };
  return { ...next, value: fitValue(next) };
}

export function chooseRuleState(rule: WorkflowRule, wanted: string): WorkflowRule {
  const state = listStates(rule).find(({ value }) => value === wanted)?.value;
  return state === undefined ? rule : { ...rule, value: { kind: 'state', state } };
}
