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
  phoneTitle: string;
  phoneParent: ReactNode;
}>;

type PageTitleProps = Pick<PageBarProps, 'phoneTitle' | 'title'>;

function PageTitle({ title, phoneTitle = title }: PageTitleProps) {
  return (
    <h1 tabIndex={-1} className={classes['title']}>
      {phoneTitle === title ? (
        title
      ) : (
        <>
          <span className={classes['wideOnly']}>{title}</span>
          <span className={classes['phoneOnly']}>{phoneTitle}</span>
        </>
      )}
    </h1>
  );
}

export function PageBar({
  title,
  count,
  parent,
  titleEnd,
  actions,
  phoneAction,
  phoneTitle,
  phoneParent,
}: PageBarProps) {
  return (
    <div className={classes['root']} data-page-bar>
      <div className={classes['place']} data-nested={flag((parent ?? phoneParent) !== undefined)}>
        {phoneParent !== undefined && <div className={classes['phoneOnly']}>{phoneParent}</div>}
        {parent !== undefined && (
          <>
            {parent}
            <span className={classes['crumb']}>
              <Icon name="chevron-right" />
            </span>
          </>
        )}
        <PageTitle title={title} phoneTitle={phoneTitle} />
        {titleEnd}
        {count !== undefined && <span className={classes['count']}>{count}</span>}
      </div>
      {actions !== undefined && <div className={classes['actions']}>{actions}</div>}
      {phoneAction !== undefined && <div className={classes['phoneAction']}>{phoneAction}</div>}
    </div>
  );
}
