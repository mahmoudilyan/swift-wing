import { formatCredits, listPageSchema, listPageSize } from '@swift-wing/shared';
import type { ListPage } from '@swift-wing/shared';
import { Button, Page, PageBar, SearchField, ViewBar } from '@swift-wing/ui';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { PageBody } from '../components/page-body.tsx';
import { PageLinks } from '../components/page-links.tsx';
import { formatCount } from '../format-count.ts';
import { useRefreshed } from '../use-refreshed.ts';
import { useTitleFocus } from '../use-title-focus.ts';
import { findListPause } from './describe-list.ts';
import { ListFilter } from './list-filter.tsx';
import { isNarrowed, writeListView } from './list-view.ts';
import classes from './lists-page.module.css';
import { PhoneListActions, PhoneLists } from './lists-phone.tsx';
import { ListsTable } from './lists-table.tsx';
import { useListSearch, useListView } from './use-list-view.ts';
import type { ListViewState } from './use-list-view.ts';

type ListsPageProps = { loaded: ListPage; loadedAt: string };

function ListsControls({ state }: { state: ListViewState }) {
  const search = useListSearch(state);
  return (
    <>
      <SearchField
        label="Search lists"
        placeholder="Search lists"
        value={search.text}
        onChange={search.type}
      />
      <ListFilter {...state} />
    </>
  );
}

function NothingMatches({ change }: Pick<ListViewState, 'change'>) {
  return (
    <PageBody>
      <p role="status" className={classes['nothing']}>
        No lists match.
      </p>
      <Button onClick={() => void change({ q: '', source: [], run: [] })}>
        Clear search and filters
      </Button>
    </PageBody>
  );
}

export function ListsPage({ loaded, loadedAt }: ListsPageProps) {
  const state = useListView();
  const { change, isChanging, view } = state;
  const search = writeListView(view);
  const { value } = useRefreshed({
    loaded,
    path: `/lists/live${search}`,
    schema: listPageSchema,
    findPause: findListPause,
  });
  const { creditsUsedMicros, lists, matchCount, totalCount } = value;
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const isSearchShown = isSearchOpen || isNarrowed(view);
  const importAddress = `/lists/import${search}`;
  useTitleFocus(view.page);

  function toggleSearch() {
    flushSync(() => {
      setIsSearchOpen(!isSearchShown);
    });
    controls.current?.querySelector('input')?.focus();
  }

  return (
    <Page>
      <PageBar
        title="Lists"
        count={formatCount(totalCount, 'list')}
        actions={
          <>
            <Button icon="import" component={Link} to={importAddress}>
              Import a CSV
            </Button>
            <Button variant="primary" icon="plus" component={Link} to="/lists/new">
              New list
            </Button>
          </>
        }
        phoneAction={
          <PhoneListActions
            importAddress={importAddress}
            isSearchShown={isSearchShown}
            onSearch={toggleSearch}
          />
        }
      />
      <div ref={controls} className={classes['controls']} data-open={isSearchShown || undefined}>
        <ViewBar note={`${formatCredits(creditsUsedMicros)} used this month`}>
          <ListsControls state={state} />
        </ViewBar>
      </div>
      <div className={classes['results']} aria-busy={isChanging}>
        <ListsTable change={change} lists={lists} loadedAt={loadedAt} view={view} />
        {lists.length > 0 && <PhoneLists lists={lists} />}
        {matchCount === 0 && <NothingMatches change={change} />}
        {matchCount > listPageSize && (
          <PageBody>
            <PageLinks itemCount={matchCount} page={view.page} />
          </PageBody>
        )}
      </div>
    </Page>
  );
}
