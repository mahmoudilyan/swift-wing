import { createPolymorphicComponent, Tooltip } from '@mantine/core';
import { blockPress } from './block-press.ts';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import classes from './icon-button.module.css';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import type { PolymorphicRoot } from './polymorphic-root.ts';

export type IconButtonProps = { icon: IconName; label: string } & Optional<{
  size: 'small' | 'phone';
  disabled: boolean;
}>;

function IconButtonRoot({
  icon,
  label,
  size = 'small',
  disabled,
  className,
  component: Root = 'button',
  onClick,
  ...rest
}: IconButtonProps & PolymorphicRoot<'button'>) {
  const isNative = Root === 'button';
  const isBlocked = disabled === true && !isNative;
  return (
    <Tooltip label={label} disabled={size === 'phone'}>
      <Root
        {...rest}
        {...(isNative ? { type: rest.type ?? 'button' } : {})}
        aria-label={label}
        className={joinClasses(classes['root'], className)}
        disabled={isNative ? flag(disabled) : undefined}
        aria-disabled={flag(isBlocked)}
        onClick={isBlocked ? blockPress : onClick}
        data-disabled={flag(disabled)}
        data-size={size}
      >
        <Icon name={icon} size={size === 'phone' ? 20 : 16} />
      </Root>
    </Tooltip>
  );
}

export const IconButton = createPolymorphicComponent<'button', IconButtonProps>(IconButtonRoot);
