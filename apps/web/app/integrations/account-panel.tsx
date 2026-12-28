import { platformLabels } from '@swift-wing/shared';
import type { IntegrationUse, PlatformConnection } from '@swift-wing/shared';
import { Button, Notice, PanelSection, SidePanel, StatusBadge } from '@swift-wing/ui';
import { ConnectButton } from '../connect/connect-button.tsx';
import { describeSignedOut } from '../connect/describe-accounts.ts';
import type { Moments } from '../describe-time.ts';
import { describeStopping } from './describe-disconnect.ts';
import { integrationsAddress, pickActivity, pickUses } from './describe-integrations.ts';
import type { LoadedIntegrations } from './describe-integrations.ts';
import { LastDays, UsedBy } from './integration-parts.tsx';
import { listPowers, sentNames } from './integration-powers.ts';
import classes from './integrations.module.css';

type AccountPanelProps = {
  account: PlatformConnection;
  loaded: LoadedIntegrations;
  moments: Moments;
  onClose: () => void;
  onDisconnect: (connectionId: string) => void;
};

type EndPartProps = Pick<AccountPanelProps, 'account' | 'onDisconnect'> & {
  uses: readonly IntegrationUse[];
};

function EndPart({ account, onDisconnect, uses }: EndPartProps) {
  const { connection, platform, state } = account;
  const canChange = platform !== 'hubspot' && platform !== 'slack' && state === 'connected';
  const stopping = describeStopping(platform, uses);
  return (
    connection !== null && (
      <PanelSection>
        <div className={classes['actions']}>
          <Button
            onClick={() => {
              onDisconnect(connection.id);
            }}
          >
            Disconnect
          </Button>
          {canChange && (
            <ConnectButton platform={platform} returnTo={integrationsAddress} variant="quiet">
              Change account
            </ConnectButton>
          )}
        </div>
        {stopping !== undefined && <p className={classes['soft']}>{stopping}</p>}
      </PanelSection>
    )
  );
}

export function AccountPanel({
  account,
  loaded,
  moments,
  onClose,
  onDisconnect,
}: AccountPanelProps) {
  const { connection, platform, state } = account;
  const uses = pickUses(loaded.uses, platform);
  const { can, cannot } = listPowers(platform);
  return (
    <SidePanel title={platformLabels[platform]} note={connection?.accountName} onClose={onClose}>
      {state === 'signed_out' && (
        <PanelSection>
          <Notice
            title={describeSignedOut(account, moments)}
            action={
              <ConnectButton platform={platform} returnTo={integrationsAddress}>
                Sign in again
              </ConnectButton>
            }
          />
        </PanelSection>
      )}
      <UsedBy uses={uses} />
      <LastDays
        activity={pickActivity(loaded.activity, platform)}
        moments={moments}
        sentName={sentNames[platform]}
      />
      <PanelSection title="What Swiftwing can do">
        {can.map((power) => (
          <StatusBadge key={power} status="done">
            {power}
          </StatusBadge>
        ))}
        <StatusBadge status="none">{cannot}</StatusBadge>
      </PanelSection>
      <EndPart account={account} uses={uses} onDisconnect={onDisconnect} />
    </SidePanel>
  );
}
