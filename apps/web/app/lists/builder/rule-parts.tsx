import { ruleFieldLabels, ruleOperatorLabels, ruleFields, ruleOperators } from '@swift-wing/shared';
import type { Rule, TechnologySlug } from '@swift-wing/shared';
import { SelectField } from '@swift-wing/ui';
import { useState } from 'react';
import { hasRange, needsNoValue } from './describe-rule.ts';
import { changeField, changeOperator, listFields, listOperators } from './edit-rules.ts';
import type { PeopleSource } from './edit-rules.ts';
import { listChoices } from './rule-choices.ts';
import type { RuleFacts } from './rule-choices.ts';
import { RuleRange } from './rule-range.tsx';
import { RuleValues } from './rule-values.tsx';

export type RuleProblem = { message: string; isShown: boolean };

type RulePartsProps = {
  rule: Rule;
  source: PeopleSource;
  facts: RuleFacts;
  problem: RuleProblem | undefined;
  onChange: (rule: Rule) => void;
  onFindCompanies: (technologies: readonly TechnologySlug[]) => void;
  size: 'form' | 'toolbar';
};

export function useRuleParts(props: RulePartsProps) {
  const { rule, source, facts, problem, onChange, onFindCompanies, size } = props;
  const [entryProblem, setEntryProblem] = useState<string>();
  const shown = entryProblem === undefined ? problem : { message: entryProblem, isShown: true };
  const messageId = `rule-${rule.id}-${size}`;
  const shared = {
    rule,
    describedBy: shown === undefined ? undefined : messageId,
    isInvalid: shown !== undefined,
  };

  function drawValue() {
    if (needsNoValue(rule.operator)) {
      return null;
    }
    if (hasRange(rule.operator)) {
      return (
        <RuleRange
          {...shared}
          onChange={(bounds) => {
            onChange({ ...rule, ...bounds });
          }}
        />
      );
    }
    return (
      <RuleValues
        key={rule.field}
        {...shared}
        choices={listChoices(source, rule.field, facts)}
        hasToolSearch={
          source === 'people' && rule.field === 'company_uses' && rule.operator === 'any_of'
        }
        onChange={(values) => {
          onChange({ ...rule, values });
        }}
        onFindCompanies={onFindCompanies}
        onProblem={setEntryProblem}
      />
    );
  }

  return {
    field: (
      <SelectField
        label="Field"
        isLabelHidden={size === 'toolbar'}
        look={size}
        options={listFields(source).map((field) => ({
          value: field,
          label: ruleFieldLabels[field],
        }))}
        value={rule.field}
        onChange={(value) => {
          const field = ruleFields.find((known) => known === value);
          if (field !== undefined && field !== rule.field) {
            setEntryProblem(undefined);
            onChange(changeField(rule, field, source));
          }
        }}
      />
    ),
    operator: (
      <SelectField
        label="Comparison"
        isLabelHidden={size === 'toolbar'}
        look={size}
        options={listOperators(source, rule.field).map((operator) => ({
          value: operator,
          label: ruleOperatorLabels[operator],
        }))}
        value={rule.operator}
        onChange={(value) => {
          const operator = ruleOperators.find((known) => known === value);
          if (operator !== undefined) {
            setEntryProblem(undefined);
            onChange(changeOperator(rule, operator));
          }
        }}
      />
    ),
    value: drawValue(),
    messageId,
    problem: shown,
  };
}
