import { createPolymorphicComponent } from '@mantine/core';
import type { ReactNode } from 'react';
import { joinClasses } from './join-classes.ts';
import classes from './landing-button.module.css';
import type { Optional } from './optional.ts';
import type { PolymorphicRoot } from './polymorphic-root.ts';

export type LandingButtonProps = { children: ReactNode } & Optional<{
  variant: 'primary' | 'outline' | 'paper';
}>;

function LandingButtonRoot({
  variant = 'primary',
  children,
  className,
  component: Root = 'a',
  ...rest
}: LandingButtonProps & PolymorphicRoot<'a'>) {
  return (
    <Root {...rest} className={joinClasses(classes['root'], className)} data-variant={variant}>
      {children}
    </Root>
  );
}

export const LandingButton = createPolymorphicComponent<'a', LandingButtonProps>(LandingButtonRoot);
