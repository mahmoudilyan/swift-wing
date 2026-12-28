import { Button, EmptyState, Page, PageBar } from '@swift-wing/ui';
import { Link } from 'react-router';
import { useDataSource } from '../shell/data-source.tsx';
import { storeStartLabel } from './companies/store-start.tsx';
import { storeStart } from './read-source.ts';
import classes from './lists-page.module.css';

export function ListsEmpty() {
  const isOff = useDataSource().mode === 'off';
  return (
    <Page>
      <PageBar title="Lists" />
      <div className={classes['empty']}>
        <EmptyState
          title="No lists yet"
          actions={
            <>
              <Button variant="primary" icon="plus" component={Link} to="/lists/new">
                New list
              </Button>
              <Button icon="import" component={Link} to="/lists/import">
                Import a CSV
              </Button>
              {!isOff && (
                <Button icon="search" component={Link} to={`/lists/new${storeStart}`}>
                  {storeStartLabel}
                </Button>
              )}
            </>
          }
        >
          A list holds the people and companies you want to reach. Search for new ones, or bring a
          CSV you already have.
        </EmptyState>
      </div>
    </Page>
  );
}
