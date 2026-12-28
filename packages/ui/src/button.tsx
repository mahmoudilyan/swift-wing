import { createPolymorphicComponent } from '@mantine/core';
import type { ReactNode } from 'react';
import { blockPress } from './block-press.ts';
import classes from './button.module.css';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import type { PolymorphicRoot } from './polymorphic-root.ts';

export type ButtonProps = { children: ReactNode } & Optional<{
  variant: 'default' | 'primary' | 'quiet' | 'night';
  size: 'control' | 'action' | 'form';
  icon: IconName;
  hasMenu: boolean;
  isBusy: boolean;
  isActive: boolean;
  isDanger: boolean;
  isWide: boolean;
  disabled: boolean;
  staysFocusable: boolean;
}>;

type PartsProps = Pick<ButtonProps, 'children' | 'hasMenu' | 'icon' | 'isBusy'>;

function ButtonParts({ children, hasMenu, icon, isBusy }: PartsProps) {
  return (
    <>
      {isBusy === true ? (
        <Icon name="running" isSpinning />
      ) : (
        icon !== undefined && <Icon name={icon} />
      )}
      <span className={classes['label']}>{children}</span>
      {hasMenu === true && isBusy !== true && <Icon name="chevron-down" />}
    </>
  );
}

function pickSize({ size, variant }: Pick<ButtonProps, 'size' | 'variant'>) {
  return size ?? (variant === 'primary' ? 'action' : 'control');
}

function ButtonRoot({
  variant,
  size,
  icon,
  hasMenu,
  isBusy,
  isActive,
  isDanger,
  isWide,
  disabled,
  staysFocusable,
  children,
  className,
  component: Root = 'button',
  onClick,
  ...rest
}: ButtonProps & PolymorphicRoot<'button'>) {
  const isNative = Root === 'button';
  const isRemoved = isNative && staysFocusable !== true;
  const isBlocked = isBusy === true || (disabled === true && !isRemoved);
  return (
    <Root
      {...rest}
      {...(isNative ? { type: rest.type ?? 'button' } : {})}
      className={joinClasses(classes['root'], className)}
      disabled={isRemoved ? flag(disabled) : undefined}
      aria-disabled={flag(isBlocked)}
      onClick={isBlocked ? blockPress : onClick}
      data-variant={variant ?? 'default'}
      data-size={pickSize({ size, variant })}
      data-busy={flag(isBusy)}
      data-active={flag(isActive)}
      data-danger={flag(isDanger)}
      data-wide={flag(isWide)}
      data-disabled={flag(disabled)}
    >
      <ButtonParts icon={icon} hasMenu={hasMenu} isBusy={isBusy}>
        {children}
      </ButtonParts>
    </Root>
  );
}

export const Button = createPolymorphicComponent<'button', ButtonProps>(ButtonRoot);
