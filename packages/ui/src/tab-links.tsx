import { createPolymorphicComponent } from '@mantine/core';
import type { ReactNode } from 'react';
import { joinClasses } from './join-classes.ts';
import type { PolymorphicRoot } from './polymorphic-root.ts';
import classes from './tab-links.module.css';

export type TabLinksProps = { label: string; children: ReactNode };
export type TabLinkProps = { isCurrent: boolean; children: ReactNode };

export function TabLinks({ label, children }: TabLinksProps) {
  return (
    <nav aria-label={label} className={classes['root']}>
      {children}
    </nav>
  );
}

function TabLinkRoot({
  isCurrent,
  children,
  className,
  component: Root = 'a',
  ...rest
}: TabLinkProps & PolymorphicRoot<'a'>) {
  return (
    <Root
      {...rest}
      className={joinClasses(classes['link'], className)}
      aria-current={isCurrent ? 'page' : undefined}
    >
      {children}
    </Root>
  );
}

export const TabLink = createPolymorphicComponent<'a', TabLinkProps>(TabLinkRoot);
