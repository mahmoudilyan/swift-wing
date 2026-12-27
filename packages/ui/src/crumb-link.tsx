import { createPolymorphicComponent } from '@mantine/core';
import classes from './crumb-link.module.css';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { PolymorphicRoot } from './polymorphic-root.ts';

export type CrumbLinkProps = { children: string };

function CrumbLinkRoot({
  children,
  className,
  component: Root = 'a',
  ...rest
}: CrumbLinkProps & PolymorphicRoot<'a'>) {
  return (
    <Root {...rest} className={joinClasses(classes['root'], className)}>
      <span className={classes['back']}>
        <Icon name="arrow-left" size={20} />
      </span>
      <span className={classes['name']}>{children}</span>
    </Root>
  );
}

export const CrumbLink = createPolymorphicComponent<'a', CrumbLinkProps>(CrumbLinkRoot);
