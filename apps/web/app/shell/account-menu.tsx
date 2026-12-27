import { OrganizationList, useClerk, useUser } from '@clerk/react-router';
import { Dialog, Menu } from '@swift-wing/ui';
import { useState } from 'react';
import type { ReactElement } from 'react';

export function useAccountName() {
  const { user } = useUser();
  return user?.fullName ?? user?.primaryEmailAddress?.emailAddress ?? 'Account';
}

type AccountMenuProps = { children: ReactElement; position: 'bottom-end' | 'top-start' };

export function AccountMenu({ children, position }: AccountMenuProps) {
  const { openUserProfile, signOut } = useClerk();
  const [isChoosing, setIsChoosing] = useState(false);
  return (
    <>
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
          <Menu.Item
            onClick={() => {
              setIsChoosing(true);
            }}
          >
            Switch workspace
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item onClick={() => void signOut({ redirectUrl: '/' })}>Sign out</Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <Dialog
        isOpen={isChoosing}
        onClose={() => {
          setIsChoosing(false);
        }}
        title="Switch workspace"
        note="Lists and credits belong to the workspace."
        width={480}
      >
        <OrganizationList
          hidePersonal
          afterCreateOrganizationUrl="/lists"
          afterSelectOrganizationUrl="/lists"
          appearance={{ elements: { header: { display: 'none' } } }}
        />
      </Dialog>
    </>
  );
}
