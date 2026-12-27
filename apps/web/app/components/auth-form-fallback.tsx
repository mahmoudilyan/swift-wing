import { Button, Notice, Skeleton } from '@swift-wing/ui';
import { useEffect, useState } from 'react';
import { reloadPage } from '../reload-page.ts';
import classes from './auth-form-fallback.module.css';

const patience = 10_000;
const formHeight = 'var(--sw-size-form)';

type AuthFormFallbackProps = { title: string; fields: readonly string[] };

export function AuthFormFallback({ title, fields }: AuthFormFallbackProps) {
  const [isLate, setIsLate] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsLate(true);
    }, patience);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className={classes['root']}>
      <h1 className={classes['title']}>{title}</h1>
      {isLate ? (
        <Notice
          isAnnounced
          title="We could not load the form"
          action={<Button onClick={reloadPage}>Reload</Button>}
        >
          Check your connection, then reload the page.
        </Notice>
      ) : (
        <div role="status" aria-label="Loading the form" className={classes['fields']}>
          <Skeleton width="100%" height={formHeight} />
          <Skeleton width="100%" height="1.0625rem" />
          {fields.map((field) => (
            <div key={field} className={classes['field']}>
              <Skeleton width="6rem" height="1.125rem" />
              <Skeleton width="100%" height={formHeight} />
            </div>
          ))}
          <Skeleton width="100%" height={formHeight} />
          <Skeleton width="60%" height="1.125rem" />
        </div>
      )}
    </div>
  );
}
