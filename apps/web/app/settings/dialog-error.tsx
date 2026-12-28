import { Notice } from '@swift-wing/ui';
import type { ReactNode } from 'react';
import classes from './dialog-parts.module.css';

type DialogErrorProps = { error: string | undefined; children?: ReactNode };

export function DialogError({ error, children }: DialogErrorProps) {
  return (
    error !== undefined && (
      <div className={classes['error']}>
        <Notice isAnnounced title={error}>
          {children}
        </Notice>
      </div>
    )
  );
}
