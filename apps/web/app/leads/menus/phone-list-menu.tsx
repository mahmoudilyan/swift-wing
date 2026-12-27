import { IconButton, Menu } from '@swift-wing/ui';
import { Link } from 'react-router';
import { formatCount } from '../../format-count.ts';
import { useList } from '../list-context.tsx';
import type { ListPage } from '../list-context.tsx';
import { ListItems } from './list-menu.tsx';
import { RunMenuItems, useCanRun } from './run-menu.tsx';

const canBeEnded: readonly string[] = ['running', 'paused', 'stopped'];

function listEndable({ state: { head } }: ListPage) {
  return head.runBar?.runs.filter(({ status }) => canBeEnded.includes(status)) ?? [];
}

export function PhoneListMenu() {
  const list = useList();
  const canRun = useCanRun();
  const { addressOf, ask, listId, runs, state, view } = list;
  const { isLive, leadCount } = state.head;
  const endable = listEndable(list);
  return (
    <Menu width={256} position="bottom-end">
      <Menu.Target>
        <IconButton icon="more" size="phone" label="More" />
      </Menu.Target>
      <Menu.Dropdown>
        {canRun && (
          <>
            <Menu.Label>Run enrichment</Menu.Label>
            <RunMenuItems />
            <Menu.Divider />
          </>
        )}
        {endable.length > 0 && (
          <Menu.Item
            onClick={() => {
              const runIds = endable.map(({ id }) => id);
              runs.press(
                { kind: 'end', label: 'End run', isDisabled: false, runIds },
                endable,
                listId,
              );
            }}
          >
            End run
          </Menu.Item>
        )}
        <Menu.Item component={Link} to={addressOf('/add-column')} disabled={isLive}>
          Add enrichment column
        </Menu.Item>
        <Menu.Item component={Link} to={addressOf('/import')} disabled={isLive}>
          Import leads
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          disabled={leadCount === 0}
          onClick={() => {
            ask({ kind: 'filter' });
          }}
        >
          {view.filters.length === 0
            ? 'Filter'
            : `Filter, ${formatCount(view.filters.length, 'rule')}`}
        </Menu.Item>
        <Menu.Item
          disabled={leadCount === 0}
          onClick={() => {
            ask({ kind: 'sort' });
          }}
        >
          {view.sort === null ? 'Sort' : 'Sort, on'}
        </Menu.Item>
        <Menu.Divider />
        <ListItems />
      </Menu.Dropdown>
    </Menu>
  );
}
