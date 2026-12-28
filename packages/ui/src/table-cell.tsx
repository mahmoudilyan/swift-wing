import type { ComponentPropsWithRef, ReactNode } from 'react';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import classes from './table-cell.module.css';

export type CellState = 'selected' | 'editing';

export type TableCellProps = Omit<ComponentPropsWithRef<'td'>, 'align' | 'children' | 'scope'> &
  Optional<{
    look: 'plain' | 'name' | 'number' | 'cost' | 'note';
    align: 'start' | 'end';
    state: CellState;
    children: ReactNode;
  }>;

function findTitle(children: ReactNode) {
  return typeof children === 'string' && children !== '' ? children : undefined;
}

export function TableCell({
  look = 'plain',
  align,
  state,
  title,
  children,
  className,
  ...rest
}: TableCellProps) {
  const isEnd = align === undefined ? look === 'cost' : align === 'end';
  const shared = {
    ...rest,
    title: title ?? findTitle(children),
    className: joinClasses(classes['root'], className),
    'data-look': look,
    'data-align': isEnd ? 'end' : 'start',
    'data-state': state,
  };
  return look === 'name' ? (
    <th {...shared} scope="row">
      {children}
    </th>
  ) : (
    <td {...shared}>{children}</td>
  );
}
