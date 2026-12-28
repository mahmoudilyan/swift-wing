import type { ReactNode } from 'react';
import classes from './signal-form.module.css';

type RuleFieldProps = {
  joiner: 'Where' | 'and';
  name: string;
  hasProblem?: boolean;
  children: ReactNode;
};

export function RuleField({ children, hasProblem = false, joiner, name }: RuleFieldProps) {
  return (
    <div className={classes['rule']} data-problem={hasProblem || undefined}>
      <span className={classes['joiner']}>{joiner}</span>
      <span className={classes['ruleName']}>{name}</span>
      <div className={classes['control']}>{children}</div>
    </div>
  );
}
