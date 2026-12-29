import { IconButton, Menu, PhoneRow, PhoneRows } from '@swift-wing/ui';
import { Link } from 'react-router';
import { describeLeads } from './describe-list.ts';
import type { ListEntry } from './describe-list.ts';
import { ListActivity } from './list-activity.tsx';

export function PhoneLists({ lists }: { lists: readonly ListEntry[] }) {
  return (
    <PhoneRows label="Lists">
      {lists.map((list) => (
        <PhoneRow
          key={list.id}
          component={Link}
          to={`/lists/${list.id}`}
          title={list.name}
          note={describeLeads(list)}
          state={<ListActivity activity={list.activity} source={list.source} />}
        />
      ))}
    </PhoneRows>
  );
}

type PhoneListActionsProps = {
  importAddress: string;
  isSearchShown: boolean;
  onSearch: () => void;
};

export function PhoneListActions({
  importAddress,
  isSearchShown,
  onSearch,
}: PhoneListActionsProps) {
  return (
    <>
      <IconButton
        size="phone"
        icon="search"
        label="Search and filter"
        aria-expanded={isSearchShown}
        onClick={onSearch}
      />
      <Menu position="bottom-end">
        <Menu.Target>
          <IconButton size="phone" icon="plus" label="New list" />
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item component={Link} to="/lists/new">
            Search for people
          </Menu.Item>
          <Menu.Item component={Link} to="/lists/new?source=companies">
            Search for companies
          </Menu.Item>
          <Menu.Item component={Link} to={importAddress}>
            Import a CSV
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </>
  );
}
