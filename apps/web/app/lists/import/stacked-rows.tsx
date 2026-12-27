import type { ReactNode } from 'react';
import classes from './stacked-rows.module.css';

export function StackedRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul role="list" aria-label={label} className={classes['rows']}>
      {children}
    </ul>
  );
}

type StackedRowProps = { title: string; note: string; children?: ReactNode };

export function StackedRow({ title, note, children }: StackedRowProps) {
  return (
    <li className={classes['row']}>
      <span className={classes['title']}>{title}</span>
      {note !== '' && <span className={classes['note']}>{note}</span>}
      {children}
    </li>
  );
}
