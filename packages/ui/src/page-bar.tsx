import type { ReactNode } from 'react';
import { flag } from './flag.ts';
import { Icon } from './icon.tsx';
import type { Optional } from './optional.ts';
import classes from './page-bar.module.css';

export type PageBarProps = { title: string } & Optional<{
  count: string;
  parent: ReactNode;
  titleEnd: ReactNode;
  actions: ReactNode;
  phoneAction: ReactNode;
}>;

export function PageBar({ title, count, parent, titleEnd, actions, phoneAction }: PageBarProps) {
  return (
    <div className={classes['root']} data-page-bar>
      <div className={classes['place']} data-nested={flag(parent !== undefined)}>
        {parent !== undefined && (
          <>
            {parent}
            <span className={classes['crumb']}>
              <Icon name="chevron-right" />
            </span>
          </>
        )}
        <h1 tabIndex={-1} className={classes['title']}>
          {title}
        </h1>
        {titleEnd}
        {count !== undefined && <span className={classes['count']}>{count}</span>}
      </div>
      {actions !== undefined && <div className={classes['actions']}>{actions}</div>}
      {phoneAction !== undefined && <div className={classes['phoneAction']}>{phoneAction}</div>}
    </div>
  );
}
