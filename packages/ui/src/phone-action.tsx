import type { ReactNode } from 'react';
import type { Optional } from './optional.ts';
import classes from './phone-action.module.css';

export type PhoneActionProps = { children: ReactNode } & Optional<{ name: string; value: string }>;

export function PhoneAction({ name, value, children }: PhoneActionProps) {
  return (
    <div className={classes['root']} data-phone-action="">
      {(name !== undefined || value !== undefined) && (
        <div className={classes['line']}>
          <span className={classes['name']}>{name}</span>
          <span className={classes['value']}>{value}</span>
        </div>
      )}
      {children}
    </div>
  );
}
