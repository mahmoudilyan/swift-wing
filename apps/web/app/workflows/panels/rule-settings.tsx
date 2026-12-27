import type { IfElseStep, WorkflowRule } from '@swift-wing/shared';
import {
  AmountField,
  Button,
  IconButton,
  PanelRule,
  PanelSection,
  Text,
  ValueField,
} from '@swift-wing/ui';
import { Fragment } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import {
  changeRuleField,
  changeRuleOperator,
  chooseRuleState,
  listOperators,
  listStates,
} from '../builder/edit-rule.ts';
import { ruleFields } from '../builder/references.ts';
import { createRule } from '../builder/step-choices.ts';
import { ChoiceField, Field, ReferenceField } from './fields.tsx';
import classes from './panel.module.css';

const mostRules = 10;

type RuleProps = {
  rule: WorkflowRule;
  position: number;
  error: string | undefined;
  onChange: (rule: WorkflowRule) => void;
  onRemove: (() => void) | undefined;
};

function RuleValueField({
  error,
  onChange,
  position,
  rule,
}: Pick<RuleProps, 'error' | 'onChange' | 'position' | 'rule'>) {
  const { value } = rule;
  const label = `Rule ${position}, value`;
  if (value.kind === 'number') {
    return (
      <AmountField
        isLabelHidden
        label={label}
        value={value.number}
        error={error}
        onChange={(number) => {
          onChange({ ...rule, value: { kind: 'number', number } });
        }}
      />
    );
  }
  return (
    <ValueField
      label={label}
      states={listStates(rule)}
      state={value.kind === 'state' ? value.state : null}
      texts={value.kind === 'text' ? value.texts : []}
      error={error}
      onChooseState={(state) => {
        onChange(chooseRuleState(rule, state));
      }}
      onChangeTexts={(texts) => {
        onChange({ ...rule, value: { kind: 'text', texts } });
      }}
    />
  );
}

function Rule({ onRemove, ...rest }: RuleProps) {
  const { onChange, position, rule } = rest;
  return (
    <Field name={`rules.${rule.id}`}>
      <PanelRule
        field={
          <div className={classes['ruleField']}>
            <ReferenceField
              isLabelHidden
              label={`Rule ${position}, field`}
              fields={ruleFields}
              reference={rule.field}
              onChange={(field) => {
                onChange(changeRuleField(rule, field));
              }}
            />
            {onRemove !== undefined && (
              <IconButton icon="cross" label={`Remove rule ${position}`} onClick={onRemove} />
            )}
          </div>
        }
        operator={
          <ChoiceField
            isLabelHidden
            label={`Rule ${position}, compare`}
            options={listOperators(rule)}
            value={rule.operator}
            onChange={(operator) => {
              onChange(changeRuleOperator(rule, operator));
            }}
          />
        }
        value={<RuleValueField {...rest} />}
      />
    </Field>
  );
}

function describeJoin({ join, rules }: IfElseStep) {
  if (join === 'or') {
    return 'one has to be true';
  }
  return rules.length > 2 ? 'all have to be true' : 'both have to be true';
}

export function RuleSettings({ step }: { step: IfElseStep }) {
  const { edits, problems } = useBuilderPage();
  const { join, rules } = step;
  const change = (next: WorkflowRule[]) => {
    edits.changeStep({ ...step, rules: next });
  };
  return (
    <PanelSection title="Yes, when">
      <div className={classes['rules']}>
        {rules.map((rule, index) => (
          <Fragment key={rule.id}>
            {index > 0 && (
              <div className={classes['joiner']}>
                <ChoiceField
                  isLabelHidden
                  label={`Between rule ${index} and rule ${index + 1}`}
                  options={[
                    { value: 'and', label: 'and' },
                    { value: 'or', label: 'or' },
                  ]}
                  value={join}
                  onChange={(value) => {
                    edits.changeStep({ ...step, join: value === 'or' ? 'or' : 'and' });
                  }}
                />
                <Text look="dense-note">{describeJoin(step)}</Text>
              </div>
            )}
            <Rule
              rule={rule}
              position={index + 1}
              error={problems.errorOf(step.id, `rules.${rule.id}`)}
              onChange={(changed) => {
                change(rules.map((item) => (item.id === rule.id ? changed : item)));
              }}
              onRemove={
                rules.length === 1
                  ? undefined
                  : () => {
                      change(rules.filter(({ id }) => id !== rule.id));
                    }
              }
            />
          </Fragment>
        ))}
        <div data-field="rules">
          <Button
            icon="plus"
            disabled={rules.length >= mostRules}
            onClick={() => {
              change([...rules, createRule(() => crypto.randomUUID())]);
            }}
          >
            Add rule
          </Button>
        </div>
      </div>
    </PanelSection>
  );
}
