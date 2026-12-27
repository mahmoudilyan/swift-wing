import { OrganizationSwitcher } from '@clerk/react-router';

export function WorkspaceSwitcher() {
  return (
    <div role="group" aria-label="Workspace">
      <OrganizationSwitcher
        hidePersonal
        skipInvitationScreen
        afterCreateOrganizationUrl="/tables"
        afterLeaveOrganizationUrl="/tables"
        afterSelectOrganizationUrl="/tables"
      />
    </div>
  );
}
