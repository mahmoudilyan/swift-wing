import type { ComponentPropsWithRef } from 'react';
import { Link } from 'react-router';
import type { LinkProps } from 'react-router';
import classes from './text-action.module.css';

export function TextLink(props: Omit<LinkProps, 'className'>) {
  return <Link {...props} className={classes['root']} />;
}

type TextButtonProps = Omit<ComponentPropsWithRef<'button'>, 'className' | 'disabled'> & {
  isDisabled?: boolean;
};

export function TextButton({ isDisabled = false, onClick, type, ...rest }: TextButtonProps) {
  return (
    <button
      {...rest}
      type={type ?? 'button'}
      className={classes['root']}
      aria-disabled={isDisabled ? true : undefined}
      onClick={(event) => {
        if (isDisabled) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    />
  );
}
