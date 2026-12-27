import type { ComponentPropsWithRef } from 'react';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { LogoName } from './logo-shapes.tsx';
import { Logo } from './logo.tsx';
import type { Optional } from './optional.ts';
import classes from './step-choice.module.css';

export type StepChoiceProps = { icon: IconName; name: string; note: string } & Optional<{
  logo: LogoName;
}> &
  Omit<ComponentPropsWithRef<'button'>, 'children' | 'name' | 'type'>;

export function StepChoice({
  icon,
  logo,
  name,
  note,
  className,
  disabled,
  ...rest
}: StepChoiceProps) {
  return (
    <button
      {...rest}
      type="button"
      className={joinClasses(classes['root'], className)}
      disabled={disabled}
      data-disabled={flag(disabled)}
    >
      <span className={classes['icon']}>
        {logo === undefined ? <Icon name={icon} /> : <Logo name={logo} />}
      </span>
      <span className={classes['words']}>
        <span className={classes['name']}>{name}</span>
        <span className={classes['note']}>{note}</span>
      </span>
    </button>
  );
}
