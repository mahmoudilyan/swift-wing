import type { ReactNode } from 'react';
import classes from './page-body.module.css';

type PageBodyProps = { children: ReactNode; isNarrow?: boolean };

export function PageBody({ children, isNarrow = false }: PageBodyProps) {
  return (
    <div className={classes['root']} data-narrow={isNarrow ? true : undefined}>
      {children}
    </div>
  );
}
