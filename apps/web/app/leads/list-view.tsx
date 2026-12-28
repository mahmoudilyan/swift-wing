import type { ListColumn } from '@swift-wing/shared';
import { Button, Dialog, Page } from '@swift-wing/ui';
import { useState } from 'react';
import { Outlet, useMatch, useNavigate, useSearchParams } from 'react-router';
import { RunBar, PhoneRunLine } from '../runs/run-bar.tsx';
import { RunDialogs } from '../runs/run-dialogs.tsx';
import { ListDialogs } from './dialogs/list-dialogs.tsx';
import { LeadGrid } from './grid/lead-grid.tsx';
import type { GridMenu } from './grid/lead-grid.tsx';
import { ListProvider } from './list-context.tsx';
import type { ListDialog } from './list-context.tsx';
import { ListNotices, NoRows, ViewStatus } from './list-states.tsx';
import classes from './list-view.module.css';
import { ColumnMenu } from './menus/column-menu.tsx';
import { LeadMenu } from './menus/lead-menu.tsx';
import { PhoneLeads } from './phone/phone-leads.tsx';
import type { LoadedList } from './store/list-state.ts';
import { FilterRules } from './toolbar/filter-rules.tsx';
import { ListToolbar } from './toolbar/list-toolbar.tsx';
import type { FilterOpening } from './toolbar/list-toolbar.tsx';
import { SortRule } from './toolbar/sort-rule.tsx';
import { useListPage } from './use-list-page.ts';

type ViewDialogProps = { dialog: ListDialog | null; onClose: () => void };

function ViewDialog({ dialog, onClose }: ViewDialogProps) {
  if (dialog?.kind !== 'filter' && dialog?.kind !== 'sort') {
    return null;
  }
  const isFilter = dialog.kind === 'filter';
  return (
    <Dialog
      isOpen
      title={isFilter ? 'Filter leads' : 'Sort leads'}
      onClose={onClose}
      actions={
        <Button variant="primary" onClick={onClose}>
          Show leads
        </Button>
      }
    >
      {isFilter ? <FilterRules startColumn={null} /> : <SortRule />}
    </Dialog>
  );
}

type GridMenusProps = {
  menu: GridMenu | null;
  onClose: () => void;
  onFilter: (column: ListColumn) => void;
};

function GridMenus({ menu, onClose, onFilter }: GridMenusProps) {
  switch (menu?.kind) {
    case 'column':
      return (
        <ColumnMenu column={menu.column} spot={menu.spot} onClose={onClose} onFilter={onFilter} />
      );
    case 'lead':
      return <LeadMenu lead={menu.lead} spot={menu.spot} onClose={onClose} />;
    case undefined:
      return null;
  }
}

export function ListView({ loaded }: { loaded: LoadedList }) {
  const { closeDialog, dialog, list, message } = useListPage(loaded);
  const [menu, setMenu] = useState<GridMenu | null>(null);
  const [filter, setFilter] = useState<FilterOpening>({ isOpen: false, column: null });
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const child = useMatch('/lists/:listId/:child/*')?.params.child;
  const runColumnId = useMatch('/lists/:listId/run/:columnId')?.params.columnId;
  const isLeadOpen = child === 'leads';
  const hasPanel = isLeadOpen || child === 'add-column' || child === 'run';
  const { addressOf, runs, state } = list;

  return (
    <ListProvider value={list}>
      <Page isFilled>
        <div className={classes['root']} data-lead-open={isLeadOpen ? true : undefined}>
          <ListToolbar filter={filter} onFilterChange={setFilter} />
          <ListNotices message={message} />
          <ViewStatus />
          <div className={classes['body']}>
            <LeadGrid
              hasPanel={hasPanel}
              shownColumnId={isLeadOpen ? searchParams.get('column') : runColumnId}
              menu={menu}
              onOpenMenu={setMenu}
              onClosePanel={() => void navigate(addressOf(''), { preventScrollReset: true })}
              onOpenLead={({ id }, column) =>
                void navigate(addressOf(`/leads/${id}`, { column: column.id }), {
                  preventScrollReset: true,
                  replace: isLeadOpen,
                })
              }
              onOpenSignal={(hitId) => void navigate(`/signals/hits/${hitId}`)}
              onFollow={({ id }, column) => {
                const shown = column?.kind === 'waterfall' ? column.id : searchParams.get('column');
                if (isLeadOpen) {
                  void navigate(
                    addressOf(`/leads/${id}`, shown === null ? {} : { column: shown }),
                    { preventScrollReset: true, replace: true },
                  );
                }
              }}
            />
            <PhoneLeads />
            <NoRows />
            {isLeadOpen && (
              <div className={classes['panel']}>
                <Outlet />
              </div>
            )}
          </div>
          <RunBar />
          <PhoneRunLine />
        </div>
        {!isLeadOpen && (
          <div className={classes['panel']} data-full="">
            <Outlet />
          </div>
        )}
      </Page>
      <GridMenus
        menu={menu}
        onClose={() => {
          setMenu(null);
        }}
        onFilter={(column) => {
          setFilter({ isOpen: true, column });
        }}
      />
      <ViewDialog dialog={dialog} onClose={closeDialog} />
      <ListDialogs dialog={dialog} onClose={closeDialog} />
      <RunDialogs controls={runs} usage={state.head.usage} />
    </ListProvider>
  );
}
