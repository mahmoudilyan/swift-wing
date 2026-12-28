import { Brand } from '@swift-wing/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import classes from './auth-page.module.css';

type AuthPageProps = { children: ReactNode; note: ReactNode };

export function AuthPage({ children, note }: AuthPageProps) {
  return (
    <div className={classes['root']}>
      <div className={classes['side']}>
        <header>
          <Link to="/" aria-label="Swiftwing home" className={classes['home']}>
            <Brand look="ink" />
          </Link>
        </header>
        <main className={classes['form']}>{children}</main>
        <footer className={classes['note']}>{note}</footer>
      </div>
      <div aria-hidden="true" className={classes['wing']}>
        <span className={classes['bar']} data-place="top" />
        <span className={classes['bar']} data-place="middle" />
        <span className={classes['bar']} data-place="low" />
      </div>
    </div>
  );
}
