import { useClerk, useUser } from '@clerk/react-router';
import { Menu } from '@swift-wing/ui';
import type { ReactElement } from 'react';

export function useAccountName() {
  const { user } = useUser();
  return user?.fullName ?? user?.primaryEmailAddress?.emailAddress ?? 'Account';
}

type AccountMenuProps = { children: ReactElement; position: 'bottom-end' | 'top-start' };

export function AccountMenu({ children, position }: AccountMenuProps) {
  const { openUserProfile, signOut } = useClerk();
  return (
    <Menu position={position} width={184}>
      <Menu.Target>{children}</Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          onClick={() => {
            openUserProfile();
          }}
        >
          Manage account
        </Menu.Item>
        <Menu.Item onClick={() => void signOut({ redirectUrl: '/' })}>Sign out</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
