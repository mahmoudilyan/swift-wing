import type { ComponentPropsWithRef, MouseEvent } from 'react';
import { VisuallyHidden } from '@mantine/core';
import classes from './column-header.module.css';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';

type OwnProps = { children: string } & Optional<{
  icon: IconName;
  progress: string;
  align: 'start' | 'end';
  sort: 'ascending' | 'descending';
  onOpenMenu: (trigger: HTMLButtonElement) => void;
  onSort: () => void;
  look: 'paper' | 'night';
  isMenuOpen: boolean;
  isNameHidden: boolean;
  buttonTabIndex: number;
}>;

export type ColumnHeaderProps = OwnProps &
  Omit<ComponentPropsWithRef<'th'>, 'align' | 'children' | 'scope'>;

type PartsProps = Pick<
  OwnProps,
  'children' | 'icon' | 'isNameHidden' | 'onOpenMenu' | 'progress' | 'sort'
>;

function HeaderParts({ children, icon, isNameHidden, onOpenMenu, progress, sort }: PartsProps) {
  return (
    <>
      <span className={classes['title']}>
        {icon !== undefined && <Icon name={icon} />}
        <span className={classes['name']}>
          {isNameHidden === true ? <VisuallyHidden>{children}</VisuallyHidden> : children}
        </span>
      </span>
      {progress !== undefined && <span className={classes['progress']}>{progress}</span>}
      {sort !== undefined && (
        <span className={classes['sort']} data-sort={sort}>
          <Icon name="arrow-up" size={14} />
        </span>
      )}
      {sort === undefined && onOpenMenu !== undefined && (
        <span className={classes['arrow']}>
          <Icon name="chevron-down" size={14} />
        </span>
      )}
    </>
  );
}

function findPress({ onOpenMenu, onSort }: Pick<OwnProps, 'onOpenMenu' | 'onSort'>) {
  if (onOpenMenu !== undefined) {
    return (event: MouseEvent<HTMLButtonElement>) => {
      onOpenMenu(event.currentTarget);
    };
  }
  return onSort;
}

export function ColumnHeader({
  children,
  icon,
  progress,
  align = 'start',
  sort,
  onOpenMenu,
  onSort,
  look = 'paper',
  isMenuOpen,
  isNameHidden,
  buttonTabIndex,
  className,
  ...rest
}: ColumnHeaderProps) {
  const press = findPress({ onOpenMenu, onSort });
  const parts = (
    <HeaderParts
      icon={icon}
      progress={progress}
      sort={sort}
      onOpenMenu={onOpenMenu}
      isNameHidden={isNameHidden}
    >
      {children}
    </HeaderParts>
  );
  return (
    <th
      {...rest}
      scope="col"
      className={joinClasses(classes['root'], className)}
      aria-sort={sort}
      data-align={align}
      data-look={look}
    >
      {press === undefined ? (
        <span className={classes['content']}>{parts}</span>
      ) : (
        <button
          type="button"
          className={classes['content']}
          onClick={press}
          tabIndex={buttonTabIndex}
          aria-haspopup={onOpenMenu === undefined ? undefined : 'menu'}
          aria-expanded={onOpenMenu === undefined ? undefined : isMenuOpen === true}
          data-open={flag(isMenuOpen)}
        >
          {parts}
        </button>
      )}
    </th>
  );
}
