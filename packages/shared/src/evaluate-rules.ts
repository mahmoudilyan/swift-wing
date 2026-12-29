import { readWholeNumber } from './lead-values.ts';
import type {
  FieldReference,
  IfElseStep,
  WorkflowRuleField,
  WorkflowField,
  WorkflowRule,
} from './workflow-definition.ts';
import type { WorkflowBranch } from './workflow-tree.ts';

export type LeadFacts = {
  fields: Partial<Record<WorkflowField, string>>;
  columns: Readonly<Record<string, string>>;
  isEmailVerified: boolean;
  isInHubspot?: boolean;
};

type State = Extract<WorkflowRule['value'], { kind: 'state' }>['state'];
type Texts = readonly string[];

function normalise(value: string) {
  return value.normalize('NFKC').trim().toLowerCase();
}

export function readReference(reference: FieldReference, { fields, columns }: LeadFacts) {
  const value = reference.kind === 'field' ? fields[reference.field] : columns[reference.columnId];
  return value?.trim() ?? '';
}

function readField(field: WorkflowRuleField, facts: LeadFacts) {
  return field.kind === 'hubspot' ? '' : readReference(field, facts);
}

function hasState({ field }: WorkflowRule, state: State, facts: LeadFacts) {
  if (field.kind === 'hubspot') {
    if (facts.isInHubspot === undefined) {
      throw new Error('HubSpot was not asked about this lead');
    }
    return state === 'known' && facts.isInHubspot;
  }
  const value = readReference(field, facts);
  if (state === 'empty') {
    return value === '';
  }
  const isWorkEmail = field.kind === 'field' && field.field === 'work_email';
  return isWorkEmail && value !== '' && facts.isEmailVerified === (state === 'verified');
}

function matchesText(operator: WorkflowRule['operator'], value: string, texts: Texts) {
  const contains = texts.some((text) => value.includes(text));
  const answers: Record<WorkflowRule['operator'], boolean> = {
    is: texts.includes(value),
    is_not: !texts.includes(value),
    contains,
    does_not_contain: !contains,
    is_over: false,
    is_under: false,
  };
  return answers[operator];
}

function matchesNumber(operator: WorkflowRule['operator'], value: string, limit: number | null) {
  const number = readWholeNumber(value);
  if (number === undefined || limit === null) {
    return false;
  }
  return (operator === 'is_over' && number > limit) || (operator === 'is_under' && number < limit);
}

function matchesRule(rule: WorkflowRule, facts: LeadFacts) {
  const { operator, value: expected } = rule;
  if (expected.kind === 'state') {
    return hasState(rule, expected.state, facts) === (operator !== 'is_not');
  }
  const value = readField(rule.field, facts);
  return expected.kind === 'number'
    ? matchesNumber(operator, value, expected.number)
    : matchesText(operator, normalise(value), expected.texts.map(normalise));
}

export function decideBranch(
  { join, rules }: Pick<IfElseStep, 'join' | 'rules'>,
  facts: LeadFacts,
): { branch: WorkflowBranch; ruleId: string | null } {
  const matches = (rule: WorkflowRule) => matchesRule(rule, facts);
  const branch = (join === 'and' ? rules.every(matches) : rules.some(matches)) ? 'yes' : 'no';
  const deciding = rules.find((rule) => matches(rule) === (branch === 'yes'));
  return { branch, ruleId: deciding?.id ?? null };
}
