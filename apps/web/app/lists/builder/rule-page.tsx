import { ruleFieldLabels } from '@swift-wing/shared';
import type { Rule } from '@swift-wing/shared';
import { Button, Dialog, RuleValue, Text } from '@swift-wing/ui';
import { RuleMessage } from './rule-message.tsx';
import { useRuleParts } from './rule-parts.tsx';
import classes from './rule-page.module.css';
import { findRuleMessage } from './rules-editor.tsx';
import type { RulesEditorProps } from './rules-editor.tsx';

type RulePageProps = RulesEditorProps & { rule: Rule; onClose: () => void };

export function RulePage({ builder, rule, onClose }: RulePageProps) {
  const { change, source } = builder;
  const { field, messageId, operator, problem, value } = useRuleParts({
    rule,
    source,
    facts: builder.builder,
    onFindCompanies: builder.findCompanies,
    problem: findRuleMessage(builder, rule.id),
    onChange: (changed) => {
      change({ kind: 'change-rule', rule: changed });
    },
    size: 'form',
  });
  return (
    <Dialog
      isOpen
      startsAt="title"
      title={ruleFieldLabels[rule.field]}
      onClose={onClose}
      actions={
        <>
          <Button
            isDanger
            onClick={() => {
              change({ kind: 'take-out', id: rule.id });
              onClose();
            }}
          >
            Take out this rule
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      {field}
      {operator}
      {value !== null && (
        <div className={classes['values']}>
          <Text look="control-label">Values</Text>
          <RuleValue isFailed={problem !== undefined}>{value}</RuleValue>
          <RuleMessage id={messageId} problem={problem} />
        </div>
      )}
    </Dialog>
  );
}
