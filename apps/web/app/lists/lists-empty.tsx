import { Button, EmptyState, Page, PageBar } from '@swift-wing/ui';
import { Link } from 'react-router';
import classes from './lists-page.module.css';

export function ListsEmpty() {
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
