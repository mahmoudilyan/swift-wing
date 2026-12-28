import { Button, Dialog } from '@swift-wing/ui';
import { Link, useNavigate, useRouteLoaderData } from 'react-router';
import { PlatformConnectRows } from '../../connect/platform-connect-row.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { loader as loadAds } from './ads.tsx';

export const handle: PageHandle = { isOverlay: true };

export function meta() {
  return [{ title: 'Connect an ad account | Swiftwing' }];
}

export default function ConnectAdAccount() {
  const navigate = useNavigate();
  const parent = useRouteLoaderData<typeof loadAds>('routes/ads/ads');
  return (
    <Dialog
      isOpen
      title="Connect an ad account"
      onClose={() => void navigate('/ads', { preventScrollReset: true })}
      footerNote={
        <Button variant="quiet" component={Link} to="/settings/connected-accounts">
          Manage connected accounts
        </Button>
      }
    >
      <PlatformConnectRows accounts={parent?.accounts ?? []} returnTo="/ads" />
    </Dialog>
  );
}
