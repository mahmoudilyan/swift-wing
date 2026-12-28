import { IconButton, Menu } from '@swift-wing/ui';
import { useList } from '../list-context.tsx';
import { exportLeads } from '../toolbar/export-leads.ts';
import { MenuLink } from './menu-link.tsx';

export function ListItems() {
  const { addressOf, listId, state } = useList();
  return (
    <>
      <MenuLink to={`/lists/new?into=${listId}`} isDisabled={state.head.isLive}>
        Find people
      </MenuLink>
      <MenuLink to={`/lists/new?into=${listId}&source=companies`} isDisabled={state.head.isLive}>
        Find companies
      </MenuLink>
      <MenuLink to={addressOf('/rename')}>Rename list</MenuLink>
      <Menu.Item
        disabled={state.head.leadCount === 0}
        onClick={() => {
          exportLeads(listId, { kind: 'all' });
        }}
      >
        Export as CSV
      </Menu.Item>
      <MenuLink to={addressOf('/delete')} isDanger>
        Delete list
      </MenuLink>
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
