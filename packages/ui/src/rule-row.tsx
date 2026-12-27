import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { IconButton } from './icon-button.tsx';
import type { Optional } from './optional.ts';
import classes from './rule-row.module.css';

export type RuleLineProps = {
  joiner: string;
  field: ReactNode;
  operator: ReactNode;
  value: ReactNode;
  onRemove: () => void;
  removeLabel: string;
};

export type RuleGroupProps = {
  joiner: string;
  match: ReactNode;
  children: ReactNode;
  onAdd: () => void;
} & Optional<{ isFull: boolean }>;

export type PanelRuleProps = { field: ReactNode; operator: ReactNode; value: ReactNode };

export function RuleLine({ joiner, field, operator, value, onRemove, removeLabel }: RuleLineProps) {
  return (
    <div className={classes['line']}>
      <span className={classes['joiner']}>{joiner}</span>
      <div className={classes['field']}>{field}</div>
      <div className={classes['operator']}>{operator}</div>
      <div className={classes['value']}>{value}</div>
      <span className={classes['remove']}>
        <IconButton icon="cross" label={removeLabel} onClick={onRemove} />
      </span>
    </div>
  );
}

export function RuleGroup({ joiner, match, children, onAdd, isFull }: RuleGroupProps) {
  return (
    <div className={classes['line']}>
      <span className={classes['joiner']} data-in-group="">
        {joiner}
      </span>
      <div className={classes['group']}>
        <div className={classes['match']}>
          <div className={classes['matchChoice']}>{match}</div>
          <span className={classes['matchWords']}>of these</span>
        </div>
        {children}
        <div>
          <Button variant="quiet" icon="plus" onClick={onAdd} disabled={isFull}>
            Add rule
          </Button>
        </div>
      </div>
    </div>
  );
}

export function PanelRule({ field, operator, value }: PanelRuleProps) {
  return (
    <div className={classes['panelRule']}>
      {field}
      <div className={classes['panelLine']}>
        <div className={classes['panelOperator']}>{operator}</div>
        <div className={classes['panelValue']}>{value}</div>
      </div>
    </div>
  );
}
