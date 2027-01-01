import { ruleFieldLabels, listRules } from '@swift-wing/shared';
import type { InnerRuleGroup, Rule } from '@swift-wing/shared';
import { Button, RuleGroup, RuleLine, SelectField, Text } from '@swift-wing/ui';
import { findRoom } from './builder-state.ts';
import { topGroupId } from './edit-rules.ts';
import { RuleMessage } from './rule-message.tsx';
import { useRuleParts } from './rule-parts.tsx';
import type { RuleProblem } from './rule-parts.tsx';
import classes from './rules-editor.module.css';
import type { Builder } from './use-builder.ts';

export type RulesEditorProps = { builder: Builder };

function joinWord(position: number, match: 'all' | 'any') {
  if (position === 0) {
    return 'Where';
  }
  return match === 'all' ? 'and' : 'or';
}

export function findRuleMessage(
  { guilty, shownProblems }: Pick<Builder, 'guilty' | 'shownProblems'>,
  id: string,
): RuleProblem | undefined {
  const missing = shownProblems?.rules.get(id);
  if (missing !== undefined) {
    return { message: missing, isShown: true };
  }
  return guilty?.id === id ? guilty : undefined;
}

function MatchChoice({
  match,
  onChange,
}: Pick<InnerRuleGroup, 'match'> & { onChange: () => void }) {
  return (
    <SelectField
      label="Match"
      isLabelHidden
      options={[
        { value: 'all', label: 'all' },
        { value: 'any', label: 'any' },
      ]}
      value={match}
      onChange={(value) => {
        if (value !== match) {
          onChange();
        }
      }}
    />
  );
}

type EditedRuleProps = RulesEditorProps & { joiner: string; rule: Rule };

function EditedRule({ builder, joiner, rule }: EditedRuleProps) {
  const { change, rules, source } = builder;
  const name = ruleFieldLabels[rule.field];
  const number = listRules(rules).findIndex((item) => item.rule.id === rule.id) + 1;
  const { field, messageId, operator, problem, value } = useRuleParts({
    rule,
    source,
    facts: builder.builder,
    onFindCompanies: builder.findCompanies,
    problem: findRuleMessage(builder, rule.id),
    onChange: (changed) => {
      change({ kind: 'change-rule', rule: changed });
    },
    size: 'toolbar',
  });
  return (
    <div role="group" aria-label={`Rule ${number}, ${name}`} data-rule={rule.id}>
      <RuleLine
        joiner={joiner}
        field={field}
        operator={operator}
        value={value}
        isFailed={problem !== undefined}
        message={<RuleMessage id={messageId} problem={problem} />}
        onRemove={() => {
          change({ kind: 'take-out', id: rule.id });
        }}
        removeLabel={`Take out ${name}`}
      />
    </div>
  );
}

export function RulesEditor({ builder }: RulesEditorProps) {
  const { change, guilty, rules } = builder;
  const { canAddGroup, fullGroups } = findRoom(rules);
  return (
    <div className={classes['root']}>
      <div className={classes['match']}>
        <Text look="control-label">Match</Text>
        <div className={classes['matchChoice']}>
          <MatchChoice
            match={rules.match}
            onChange={() => {
              change({ kind: 'toggle-match', groupId: topGroupId });
            }}
          />
        </div>
        <Text look="control-label">of these</Text>
      </div>
      {rules.rules.map((item, position) => {
        const joiner = joinWord(position, rules.match);
        return item.kind === 'rule' ? (
          <EditedRule key={item.id} builder={builder} joiner={joiner} rule={item} />
        ) : (
          <RuleGroup
            key={item.id}
            joiner={joiner}
            match={
              <MatchChoice
                match={item.match}
                onChange={() => {
                  change({ kind: 'toggle-match', groupId: item.id });
                }}
              />
            }
            isFailed={guilty?.id === item.id}
            isFull={fullGroups.has(item.id)}
            onAdd={() => {
              change({ kind: 'add-rule', groupId: item.id });
            }}
          >
            {item.rules.map((rule, place) => (
              <EditedRule
                key={rule.id}
                builder={builder}
                joiner={joinWord(place, item.match)}
                rule={rule}
              />
            ))}
          </RuleGroup>
        );
      })}
      <div className={classes['add']}>
        <Button
          icon="plus"
          data-add-rule=""
          disabled={fullGroups.has(topGroupId)}
          onClick={() => {
            change({ kind: 'add-rule', groupId: topGroupId });
          }}
        >
          Add rule
        </Button>
        {canAddGroup && (
          <Button
            variant="quiet"
            icon="plus"
            onClick={() => {
              change({ kind: 'add-group' });
            }}
          >
            Add group
          </Button>
        )}
      </div>
    </div>
  );
}
