import type { ReactNode } from 'react';
import classes from './empty-state.module.css';
import type { Optional } from './optional.ts';

export type EmptyStateProps = { title: string; children: ReactNode } & Optional<{
  actions: ReactNode;
  level: 1 | 2;
}>;

export function EmptyState({ title, children, actions, level = 2 }: EmptyStateProps) {
  return (
    <div className={classes['root']}>
      {level === 1 ? (
        <h1 tabIndex={-1} className={classes['title']}>
          {title}
        </h1>
      ) : (
        <h2 className={classes['title']}>{title}</h2>
      )}
      <div className={classes['text']}>{children}</div>
      {actions !== undefined && <div className={classes['actions']}>{actions}</div>}
    </div>
  );
}
