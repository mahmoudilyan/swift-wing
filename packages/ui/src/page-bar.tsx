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
  titleEditor: ReactNode;
  onPressTitle: () => void;
}>;

type PageTitleProps = Pick<PageBarProps, 'onPressTitle' | 'phoneTitle' | 'title'>;

function WideTitle({ title, onPressTitle }: Pick<PageTitleProps, 'onPressTitle' | 'title'>) {
  return onPressTitle === undefined ? (
    title
  ) : (
    <button type="button" className={classes['titleButton']} title="Rename" onClick={onPressTitle}>
      {title}
    </button>
  );
}

function PageTitle({ title, phoneTitle = title, onPressTitle }: PageTitleProps) {
  return (
    <h1 tabIndex={-1} className={classes['title']}>
      {phoneTitle === title && onPressTitle === undefined ? (
        title
      ) : (
        <>
          <span className={classes['wideOnly']}>
            <WideTitle title={title} onPressTitle={onPressTitle} />
          </span>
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
  titleEditor,
  onPressTitle,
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
        <div className={classes['titlePart']} data-edited={flag(titleEditor !== undefined)}>
          <PageTitle title={title} phoneTitle={phoneTitle} onPressTitle={onPressTitle} />
        </div>
        {titleEditor !== undefined && <div className={classes['wideOnly']}>{titleEditor}</div>}
        {titleEnd}
        {count !== undefined && <span className={classes['count']}>{count}</span>}
      </div>
      {actions !== undefined && <div className={classes['actions']}>{actions}</div>}
      {phoneAction !== undefined && <div className={classes['phoneAction']}>{phoneAction}</div>}
    </div>
  );
}
