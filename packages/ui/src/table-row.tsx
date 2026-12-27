import { createPolymorphicComponent } from '@mantine/core';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { flag } from './flag.ts';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import type { PolymorphicRoot } from './polymorphic-root.ts';
import classes from './table-row.module.css';

export type TableRowProps = Omit<ComponentPropsWithRef<'tr'>, 'children'> & {
  children: ReactNode;
} & Optional<{ isSelected: boolean }>;

export function TableRow({ isSelected, children, className, ...rest }: TableRowProps) {
  return (
    <tr
      {...rest}
      className={joinClasses(classes['root'], className)}
      data-table-row=""
      data-selected={flag(isSelected)}
    >
      {children}
    </tr>
  );
}

export type RowLinkProps = { children: ReactNode };

function RowLinkRoot({
  children,
  className,
  component: Root = 'a',
  ...rest
}: RowLinkProps & PolymorphicRoot<'a'>) {
  return (
    <Root {...rest} className={joinClasses(classes['link'], className)}>
      {children}
    </Root>
  );
}

export const RowLink = createPolymorphicComponent<'a', RowLinkProps>(RowLinkRoot);
