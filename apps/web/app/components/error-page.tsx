import { Brand, Button, EmptyState } from '@swift-wing/ui';
import { useLocation } from 'react-router';
import { describeError } from '../describe-error.ts';
import classes from './error-page.module.css';

export function ErrorPage({ error }: { error: unknown }) {
  const { pathname, search } = useLocation();
  const { isMissing, text, title } = describeError(error);
  return (
    <main className={classes['root']}>
      <Brand look="ink" />
      <EmptyState
        level={1}
        title={title}
        actions={
          <>
            {!isMissing && (
              <Button variant="primary" component="a" href={`${pathname}${search}`}>
                Try again
              </Button>
            )}
            <Button component="a" href="/">
              Go to the home page
            </Button>
          </>
        }
      >
        {text}
      </EmptyState>
    </main>
  );
}
