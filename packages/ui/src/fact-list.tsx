import type { ReactNode } from 'react';
import classes from './fact-list.module.css';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';

export type FactListProps = { children: ReactNode };
export type FactRowProps = { name: string; children: ReactNode } & Optional<{ isTotal: boolean }>;

export function FactList({ children }: FactListProps) {
  return <dl className={classes['root']}>{children}</dl>;
}

export function FactRow({ name, children, isTotal }: FactRowProps) {
  return (
    <div className={classes['row']} data-total={flag(isTotal)}>
      <dt className={classes['name']}>{name}</dt>
      <dd className={classes['value']}>{children}</dd>
    </div>
  );
}
