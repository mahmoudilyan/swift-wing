import type { ReactNode } from 'react';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';
import classes from './page.module.css';

export type PageProps = { children: ReactNode } & Optional<{ isFilled: boolean }>;

export function Page({ children, isFilled }: PageProps) {
  return (
    <div className={classes['root']} data-filled={flag(isFilled)}>
      {children}
    </div>
  );
}
