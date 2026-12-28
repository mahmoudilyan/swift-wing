import { Navigate, useNavigate, useOutletContext, useParams } from 'react-router';
import { AccountPanel } from '../../integrations/account-panel.tsx';
import {
  findGuide,
  findPlatform,
  integrationsAddress,
} from '../../integrations/describe-integrations.ts';
import type { IntegrationsOutlet } from '../../integrations/integrations-outlet.ts';
import classes from '../../integrations/integrations.module.css';
import { GuidePanel, WebhookPanel } from '../../integrations/webhook-panel.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';

export const handle: PageHandle = { isOverlay: true };

function OpenIntegration() {
  const { integration } = useParams();
  const { loaded, moments, onDisconnect } = useOutletContext<IntegrationsOutlet>();
  const navigate = useNavigate();
  const onClose = () => void navigate(integrationsAddress, { preventScrollReset: true });
  const platform = findPlatform(integration);
  const account = loaded.accounts.find((candidate) => candidate.platform === platform);
  const guide = findGuide(integration);
  if (account !== undefined && account.connection !== null) {
    return (
      <AccountPanel
        key={integration}
        account={account}
        loaded={loaded}
        moments={moments}
        onClose={onClose}
        onDisconnect={onDisconnect}
      />
    );
  }
  if (guide !== undefined) {
    return (
      <GuidePanel
        key={integration}
        guide={guide}
        isSetUp={loaded.webhook.setUp}
        onClose={onClose}
      />
    );
  }
  return integration === 'webhooks' ? (
    <WebhookPanel key={integration} loaded={loaded} moments={moments} onClose={onClose} />
  ) : (
    <Navigate to={integrationsAddress} replace />
  );
}

export default function Integration() {
  return (
    <div className={classes['panel']}>
      <OpenIntegration />
    </div>
  );
}
