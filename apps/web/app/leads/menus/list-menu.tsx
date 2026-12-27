import { IconButton, Menu } from '@swift-wing/ui';
import { useList } from '../list-context.tsx';
import { exportLeads } from '../toolbar/export-leads.ts';

export function ListItems() {
  const { ask, listId, state } = useList();
  return (
    <>
      <Menu.Item
        onClick={() => {
          ask({ kind: 'rename-list' });
        }}
      >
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
      <Menu.Item
        onClick={() => {
          ask({ kind: 'delete-list' });
        }}
      >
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
