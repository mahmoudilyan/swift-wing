import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { flag } from './flag.ts';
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
} & Optional<{ isOperatorWide: boolean; isFailed: boolean; message: ReactNode }>;

export type RuleGroupProps = {
  joiner: string;
  match: ReactNode;
  children: ReactNode;
  onAdd: () => void;
} & Optional<{ isFull: boolean; isFailed: boolean }>;

export type RuleValueProps = { children: ReactNode } & Optional<{ isFailed: boolean }>;

export type PanelRuleProps = { field: ReactNode; operator: ReactNode; value: ReactNode };

export function RuleValue({ children, isFailed }: RuleValueProps) {
  return (
    <div
      className={classes['value']}
      data-failed={flag(isFailed)}
      onClick={({ currentTarget, target }) => {
        if (target === currentTarget) {
          currentTarget.querySelector('input')?.focus();
        }
      }}
    >
      {children}
    </div>
  );
}

export function RuleLine({
  joiner,
  field,
  operator,
  value,
  onRemove,
  removeLabel,
  isOperatorWide,
  isFailed,
  message,
}: RuleLineProps) {
  return (
    <div className={classes['line']}>
      <span className={classes['joiner']}>{joiner}</span>
      <div className={classes['field']}>{field}</div>
      <div className={classes['operator']} data-wide={flag(isOperatorWide)}>
        {operator}
      </div>
      <div className={classes['valuePart']}>
        {value !== null && <RuleValue isFailed={isFailed}>{value}</RuleValue>}
        {message}
      </div>
      <span className={classes['remove']}>
        <IconButton icon="cross" label={removeLabel} onClick={onRemove} />
      </span>
    </div>
  );
}

export function RuleGroup({ joiner, match, children, onAdd, isFull, isFailed }: RuleGroupProps) {
  return (
    <div className={classes['line']}>
      <span className={classes['joiner']} data-in-group="">
        {joiner}
      </span>
      <div className={classes['group']} data-failed={flag(isFailed)}>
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
        {value !== null && <div className={classes['panelValue']}>{value}</div>}
      </div>
    </div>
  );
}
