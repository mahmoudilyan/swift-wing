import { isAdPlatform, platformLabels } from '@swift-wing/shared';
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
  isAdmin: boolean;
  uses: readonly IntegrationUse[];
};

function EndPart({ account, isAdmin, onDisconnect, uses }: EndPartProps) {
  const { connection, platform, state } = account;
  const canChange = isAdPlatform(platform) && state === 'connected';
  const stopping = describeStopping(platform, uses);
  if (connection === null) {
    return null;
  }
  return (
    <PanelSection>
      {isAdmin ? (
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
      ) : (
        <p className={classes['soft']}>
          Only an admin of this workspace can disconnect it{canChange && ' or change the account'}.
        </p>
      )}
      {stopping !== undefined && <p className={classes['soft']}>{stopping}</p>}
    </PanelSection>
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
  const { can, cannot } = listPowers(account);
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
      {account.needsSignIn && (
        <PanelSection>
          <Notice
            tone="plain"
            title="An admin can sign in once more to read companies"
            action={
              <ConnectButton platform={platform} returnTo={integrationsAddress}>
                Sign in once more
              </ConnectButton>
            }
          >
            Needed to leave out customers, and to ask if a lead is in HubSpot. Sending contacts goes
            on without it.
          </Notice>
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
      <EndPart account={account} isAdmin={loaded.isAdmin} uses={uses} onDisconnect={onDisconnect} />
    </SidePanel>
  );
}
