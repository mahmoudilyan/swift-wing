import { Button, EmptyState } from '@swift-wing/ui';
import { Link, useRevalidator } from 'react-router';
import { describeError } from '../describe-error.ts';
import classes from './page-error.module.css';

export function PageError({ error }: { error: unknown }) {
  const { revalidate, state } = useRevalidator();
  const { isMissing, text, title } = describeError(error);
  return (
    <div className={classes['root']}>
      <EmptyState
        level={1}
        title={title}
        actions={
          isMissing ? (
            <Button variant="primary" component={Link} to="/lists">
              Go to your lists
            </Button>
          ) : (
            <Button
              variant="primary"
              isBusy={state === 'loading'}
              onClick={() => void revalidate()}
            >
              {state === 'loading' ? 'Trying again' : 'Try again'}
            </Button>
          )
        }
      >
        {text}
      </EmptyState>
    </div>
  );
}
