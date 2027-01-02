import { CrumbLink, Page, PageBar, TabLink, TabLinks } from '@swift-wing/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import classes from './settings-page.module.css';

export const adminNote = 'Only an admin of this workspace can change this.';

const places = [
  { address: '/settings', name: 'Workspace', phoneTitle: 'Workspace settings' },
  { address: '/settings/plan', name: 'Plan and credits', phoneTitle: 'Plan and invoices' },
  {
    address: '/settings/integrations',
    name: 'Integrations',
    phoneTitle: 'Integrations',
  },
  {
    address: '/settings/website-script',
    name: 'Website script',
    phoneTitle: 'Website script',
  },
] as const;

type SettingsPageProps = {
  address: (typeof places)[number]['address'];
  children: ReactNode;
  actions?: ReactNode;
  message?: ReactNode;
  problem?: ReactNode;
  phoneTools?: ReactNode;
};

export function SettingsPage({
  address,
  actions,
  children,
  message,
  phoneTools,
  problem,
}: SettingsPageProps) {
  const place = places.find((candidate) => candidate.address === address);
  return (
    <Page>
      <PageBar
        title="Settings"
        phoneTitle={place?.phoneTitle}
        phoneParent={
          <CrumbLink component={Link} to="/more">
            More
          </CrumbLink>
        }
        actions={actions}
      />
      <div className={classes['tabs']}>
        <TabLinks label="Settings">
          {places.map(({ address: to, name }) => (
            <TabLink key={to} component={Link} to={to} isCurrent={to === address}>
              {name}
            </TabLink>
          ))}
        </TabLinks>
      </div>
      {phoneTools}
      <div className={classes['messages']}>
        <div role="status">{message}</div>
        {problem}
      </div>
      {children}
    </Page>
  );
}

export function SettingsParts({ children }: { children: ReactNode }) {
  return <div className={classes['parts']}>{children}</div>;
}
