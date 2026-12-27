import { OrganizationSwitcher } from '@clerk/react-router';

export function WorkspaceSwitcher() {
  return (
    <OrganizationSwitcher
      hidePersonal
      afterCreateOrganizationUrl="/tables"
      afterLeaveOrganizationUrl="/"
      afterSelectOrganizationUrl="/tables"
    />
  );
}
