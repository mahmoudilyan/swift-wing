import type { ReactNode } from 'react';
import type { Optional } from './optional.ts';
import classes from './view-bar.module.css';

export type ViewBarProps = { children: ReactNode } & Optional<{ note: ReactNode }>;

export function ViewBar({ children, note }: ViewBarProps) {
  return (
    <div className={classes['root']}>
      <div className={classes['controls']}>{children}</div>
      {note !== undefined && <div className={classes['note']}>{note}</div>}
    </div>
  );
}
