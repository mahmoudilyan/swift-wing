import type { ListColumn } from '@swift-wing/shared';
import { Button, CrumbLink, PageBar, Popover, ViewBar } from '@swift-wing/ui';
import { Link } from 'react-router';
import { formatCount, formatNumber } from '../../format-count.ts';
import { describeBuild, describeCount } from '../describe-count.ts';
import { mostNotContacted } from '../dialogs/list-dialogs.tsx';
import { useList } from '../list-context.tsx';
import { ListMenu } from '../menus/list-menu.tsx';
import { PhoneListMenu } from '../menus/phone-list-menu.tsx';
import { RunMenu } from '../menus/run-menu.tsx';
import { SendThroughMenu } from '../../workflows/send-through-menu.tsx';
import { noSelection, writeSelection } from '../selection.ts';
import { exportLeads } from './export-leads.ts';
import { FilterRules } from './filter-rules.tsx';
import { LeadSearch } from './lead-search.tsx';
import classes from './list-toolbar.module.css';
import { SortRule } from './sort-rule.tsx';
import ruleClasses from './view-rules.module.css';

export type FilterOpening = { isOpen: boolean; column: ListColumn | null };

function SelectionBar() {
  const { ask, listId, select, selectedCount, selection, state } = useList();
  return (
    <div className={classes['selection']}>
      <span role="status">{`${formatNumber(selectedCount)} selected`}</span>
      <Button
        variant="quiet"
        onClick={() => {
          exportLeads(listId, writeSelection(selection));
        }}
      >
        Export
      </Button>
      <SendThroughMenu />
      <Button
        variant="quiet"
        disabled={selection.kind === 'view' || selectedCount > mostNotContacted}
        onClick={() => {
          ask({ kind: 'do-not-contact', leads: null });
        }}
      >
        Don't contact
      </Button>
      <Button
        variant="quiet"
        disabled={state.head.isLive}
        onClick={() => {
          ask({ kind: 'delete-leads', leads: null });
        }}
      >
        Delete
      </Button>
      <Button
        variant="quiet"
        onClick={() => {
          select(() => noSelection);
        }}
      >
        Clear
      </Button>
    </div>
  );
}

function ListActions() {
  const { addressOf, state } = useList();
  const { isLive } = state.head;
  return (
    <>
      <Button component={Link} to={addressOf('/import')} icon="import" disabled={isLive}>
        Import leads
      </Button>
      <Button component={Link} to={addressOf('/add-column')} icon="plus" disabled={isLive}>
        Add enrichment column
      </Button>
      <RunMenu />
    </>
  );
}

type ViewButtonsProps = {
  filter: FilterOpening;
  onFilterChange: (opening: FilterOpening) => void;
};

function ViewButtons({ filter, onFilterChange }: ViewButtonsProps) {
  const { state, view } = useList();
  const isEmpty = state.head.leadCount === 0;
  const filterCount = view.filters.length;
  return (
    <>
      <Popover
        width={560}
        isOpen={filter.isOpen}
        onOpenChange={(isOpen) => {
          onFilterChange({ isOpen, column: null });
        }}
        trigger={
          <Button
            variant="quiet"
            icon="filter"
            isActive={filterCount > 0}
            disabled={isEmpty}
            onClick={() => {
              onFilterChange({ isOpen: !filter.isOpen, column: null });
            }}
          >
            {filterCount === 0 ? 'Filter' : formatCount(filterCount, 'filter')}
          </Button>
        }
      >
        <h2 className={ruleClasses['title']}>Filter leads</h2>
        <FilterRules startColumn={filter.column} />
      </Popover>
      <Popover
        width={344}
        trigger={
          <Button variant="quiet" icon="sort" isActive={view.sort !== null} disabled={isEmpty}>
            {view.sort === null ? 'Sort' : '1 sort'}
          </Button>
        }
      >
        <h2 className={ruleClasses['title']}>Sort leads</h2>
        <SortRule />
      </Popover>
    </>
  );
}

export function ListToolbar(props: ViewButtonsProps) {
  const { selectedCount, state } = useList();
  const { head } = state;
  const build = describeBuild(head);
  return (
    <>
      <PageBar
        title={head.name}
        count={describeCount(state)}
        titleEnd={
          <span className={`${classes['wideOnly']} ${classes['listMenu']}`}>
            <ListMenu />
          </span>
        }
        phoneParent={
          <CrumbLink component={Link} to="/lists">
            Lists
          </CrumbLink>
        }
        phoneAction={<PhoneListMenu />}
        actions={<ListActions />}
      />
      <ViewBar note={selectedCount > 0 ? <SelectionBar /> : build}>
        <LeadSearch placeholder="Search leads" className={classes['wideSearch']} />
        <LeadSearch
          placeholder={
            head.leadCount === 0 ? 'Search leads' : `Search ${formatCount(head.leadCount, 'lead')}`
          }
          className={classes['phoneSearch']}
        />
        <span className={classes['wideOnly']}>
          <ViewButtons {...props} />
        </span>
      </ViewBar>
    </>
  );
}
