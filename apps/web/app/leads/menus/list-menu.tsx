import { IconButton, Menu } from '@swift-wing/ui';
import { Link } from 'react-router';
import { useList } from '../list-context.tsx';
import { exportLeads } from '../toolbar/export-leads.ts';

export function ListItems() {
  const { addressOf, listId, state } = useList();
  return (
    <>
      <Menu.Item component={Link} to={`/lists/new?into=${listId}`} disabled={state.head.isLive}>
        Find people
      </Menu.Item>
      <Menu.Item component={Link} to={addressOf('/rename')} preventScrollReset>
        Rename list
      </Menu.Item>
      <Menu.Item
        disabled={state.head.leadCount === 0}
        onClick={() => {
          exportLeads(listId, { kind: 'all' });
        }}
      >
        Export as CSV
      </Menu.Item>
      <Menu.Item component={Link} to={addressOf('/delete')} preventScrollReset data-danger="">
        Delete list
      </Menu.Item>
    </>
  );
}

export function ListMenu() {
  return (
    <Menu width={184}>
      <Menu.Target>
        <IconButton icon="chevron-down" label="List actions" />
      </Menu.Target>
      <Menu.Dropdown>
        <ListItems />
      </Menu.Dropdown>
    </Menu>
  );
}
