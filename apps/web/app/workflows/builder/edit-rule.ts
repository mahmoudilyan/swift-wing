import { isAboutHubspot } from '@swift-wing/shared';
import type { WorkflowOptions, WorkflowRule, WorkflowRuleField } from '@swift-wing/shared';
import type { SelectFieldOption } from '@swift-wing/ui';
import { listReferences, readReference, ruleFields, writeReference } from './references.ts';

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

const hubspotOperators = [
  { value: 'is', label: 'has this lead already' },
  { value: 'is_not', label: "doesn't have this lead yet" },
] as const;

const allOperators = [...textOperators, ...sizeOperators];
const hubspotField = 'hubspot';

export function writeRuleField(field: WorkflowRuleField) {
  return field.kind === 'hubspot' ? hubspotField : writeReference(field);
}

export function readRuleField(text: string): WorkflowRuleField | null {
  return text === hubspotField ? { kind: 'hubspot' } : readReference(text);
}

export function listRuleFields(
  chosen: WorkflowRuleField,
  list: WorkflowOptions['lists'][number] | undefined,
): SelectFieldOption[] {
  return [
    ...listReferences({
      fields: ruleFields,
      list,
      chosen: chosen.kind === 'hubspot' ? null : chosen,
    }),
    { value: hubspotField, label: 'HubSpot' },
  ];
}

function isField({ field: reference }: Pick<WorkflowRule, 'field'>, field: string) {
  return reference.kind === 'field' && reference.field === field;
}

export function listOperators(rule: Pick<WorkflowRule, 'field'>): SelectFieldOption[] {
  if (isAboutHubspot(rule)) {
    return [...hubspotOperators];
  }
  return isField(rule, 'company_size') ? allOperators : [...textOperators];
}

function comparesSize(operator: Operator) {
  return operator === 'is_over' || operator === 'is_under';
}

export function listStates({ field, operator }: Pick<WorkflowRule, 'field' | 'operator'>) {
  if (isAboutHubspot({ field }) || (operator !== 'is' && operator !== 'is_not')) {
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
  if (isAboutHubspot({ field })) {
    return { kind: 'state', state: 'known' };
  }
  if (comparesSize(operator)) {
    return value.kind === 'number' ? value : { kind: 'number', number: null };
  }
  const isStateGone =
    value.kind === 'state' &&
    !listStates({ field, operator }).some((state) => state.value === value.state);
  return value.kind === 'number' || isStateGone ? { kind: 'text', texts: [] } : value;
}

export function changeRuleField(rule: WorkflowRule, field: WorkflowRuleField): WorkflowRule {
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
