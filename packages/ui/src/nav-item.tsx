import { createPolymorphicComponent } from '@mantine/core';
import type { ReactNode } from 'react';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import classes from './nav-item.module.css';
import type { Optional } from './optional.ts';
import type { PolymorphicRoot } from './polymorphic-root.ts';

export type NavItemProps = { icon: IconName; children: ReactNode } & Optional<{
  isCurrent: boolean;
}>;

function NavItemRoot({
  icon,
  isCurrent,
  children,
  className,
  component: Root = 'a',
  ...rest
}: NavItemProps & PolymorphicRoot<'a'>) {
  return (
    <Root
      {...rest}
      {...(Root === 'button' ? { type: 'button' } : {})}
      className={joinClasses(classes['root'], className)}
      aria-current={isCurrent === true ? 'page' : undefined}
    >
      <Icon name={icon} />
      <span className={classes['name']}>{children}</span>
    </Root>
  );
}

export const NavItem = createPolymorphicComponent<'a', NavItemProps>(NavItemRoot);
