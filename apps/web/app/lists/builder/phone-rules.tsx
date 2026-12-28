import type { InnerRuleGroup, Rule } from '@swift-wing/shared';
import { Button, PhoneRule, Text } from '@swift-wing/ui';
import { findRoom } from './builder-state.ts';
import { describeRule } from './describe-rule.ts';
import { topGroupId } from './edit-rules.ts';
import classes from './phone-rules.module.css';
import { listChoices } from './rule-choices.ts';
import { findRuleMessage } from './rules-editor.tsx';
import type { RulesEditorProps } from './rules-editor.tsx';

type PhoneRulesProps = RulesEditorProps & { onOpen: (ruleId: string) => void };

function MatchToggle({
  match,
  onToggle,
  place,
}: Pick<InnerRuleGroup, 'match'> & { onToggle: () => void; place: 'group' | 'top' }) {
  const word = match === 'all' ? 'all' : 'any';
  return (
    <button type="button" className={classes['toggle']} onClick={onToggle}>
      <Text look="control-label">
        {place === 'top' ? `Match ${word} of these` : `${word === 'all' ? 'All' : 'Any'} of these`}
      </Text>
    </button>
  );
}

export function PhoneRules({ builder, onOpen }: PhoneRulesProps) {
  const { builder: facts, change, guilty, rules, source } = builder;
  const { canAddGroup, fullGroups } = findRoom(rules);

  function draw(rule: Rule) {
    const { message, isShown } = findRuleMessage(builder, rule.id) ?? {};
    return (
      <PhoneRule
        key={rule.id}
        data-phone-rule={rule.id}
        {...describeRule(rule, listChoices(source, rule.field, facts))}
        problem={isShown === false ? 'Leaves nobody' : message}
        onClick={() => {
          onOpen(rule.id);
        }}
      />
    );
  }

  return (
    <div className={classes['root']}>
      <MatchToggle
        match={rules.match}
        place="top"
        onToggle={() => {
          change({ kind: 'toggle-match', groupId: topGroupId });
        }}
      />
      {rules.rules.map((item) =>
        item.kind === 'rule' ? (
          draw(item)
        ) : (
          <div
            key={item.id}
            className={classes['group']}
            data-failed={guilty?.id === item.id || undefined}
          >
            <MatchToggle
              match={item.match}
              place="group"
              onToggle={() => {
                change({ kind: 'toggle-match', groupId: item.id });
              }}
            />
            {item.rules.map(draw)}
            {guilty?.id === item.id && (
              <Text look="dense-note" tone="failed">
                Leaves nobody
              </Text>
            )}
            <Button
              variant="quiet"
              icon="plus"
              disabled={fullGroups.has(item.id)}
              onClick={() => {
                change({ kind: 'add-rule', groupId: item.id });
              }}
            >
              Add rule
            </Button>
          </div>
        ),
      )}
      <Button
        icon="plus"
        data-add-rule=""
        isWide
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
          isWide
          onClick={() => {
            change({ kind: 'add-group' });
          }}
        >
          Add group
        </Button>
      )}
    </div>
  );
}
