import { createPolymorphicComponent } from '@mantine/core';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import type { PolymorphicRoot } from './polymorphic-root.ts';
import classes from './signal-choice.module.css';

export type SignalChoiceProps = {
  icon: IconName;
  name: string;
  note: string;
  end: string;
} & Optional<{ isLocked: boolean }>;

function SignalChoiceRoot({
  icon,
  name,
  note,
  end,
  isLocked,
  className,
  component: Root = 'a',
  ...rest
}: SignalChoiceProps & PolymorphicRoot<'a'>) {
  return (
    <Root
      {...rest}
      {...(Root === 'button' ? { type: 'button' } : {})}
      className={joinClasses(classes['root'], className)}
      data-locked={flag(isLocked)}
    >
      <span className={classes['icon']}>
        <Icon name={icon} />
      </span>
      <span className={classes['words']}>
        <span className={classes['name']}>{name}</span>
        <span className={classes['note']}>{note}</span>
      </span>
      <span className={classes['end']}>{end}</span>
    </Root>
  );
}

export const SignalChoice = createPolymorphicComponent<'a', SignalChoiceProps>(SignalChoiceRoot);
