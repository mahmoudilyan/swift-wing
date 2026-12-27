import { ruleFieldLabels, ruleOperatorLabels } from '@swift-wing/shared';
import type { InnerRuleGroup, Rule, RuleField, RuleOperator } from '@swift-wing/shared';
import { formatNumber } from '../../format-count.ts';
import { labelValue } from './rule-choices.ts';
import type { RuleChoices } from './rule-choices.ts';

export function hasRange(operator: RuleOperator) {
  return operator === 'between' || operator === 'over' || operator === 'under';
}

export function needsNoValue(operator: RuleOperator) {
  return operator === 'is_empty' || operator === 'is_not_empty';
}

function describeRange({ operator, from, to }: Rule) {
  const bounds = operator === 'between' ? [from, to] : [operator === 'over' ? from : to];
  return bounds.includes(undefined)
    ? undefined
    : `${bounds.map((bound) => formatNumber(bound ?? 0)).join(' to ')} people`;
}

function describeValues(rule: Rule, choices: RuleChoices) {
  if (hasRange(rule.operator)) {
    return describeRange(rule);
  }
  return rule.values.length === 0
    ? undefined
    : rule.values.map((value) => labelValue(rule.field, value, choices)).join(', ');
}

function describeSubject(field: RuleField, operator: RuleOperator) {
  const words = ruleOperatorLabels[operator];
  return `${ruleFieldLabels[field]} ${field === 'company_uses' ? words.replace(/^is /, '') : words}`;
}

export function describeRule(rule: Rule, choices: RuleChoices) {
  const { field, operator } = rule;
  return needsNoValue(operator)
    ? { subject: ruleFieldLabels[field], values: ruleOperatorLabels[operator] }
    : {
        subject: describeSubject(field, operator),
        values: describeValues(rule, choices) ?? 'Choose values',
      };
}

export function nameGroup({ match, rules }: InnerRuleGroup) {
  const names = new Set(rules.map(({ field }) => ruleFieldLabels[field]));
  return [...names].join(match === 'any' ? ' or ' : ' and ');
}
