import { platformLabels } from '@swift-wing/shared';
import type { PlatformConnection } from '@swift-wing/shared';
import { PlatformRow } from '@swift-wing/ui';
import { useId } from 'react';
import { ConnectButton } from './connect-button.tsx';
import classes from './platform-connect-row.module.css';
import { connectNotes, findAccountAction, notSetUp } from './describe-accounts.ts';
import { platformLogos } from './platform-logos.ts';

type PlatformConnectRowProps = { account: PlatformConnection; returnTo: string };

export function PlatformConnectRow({ account, returnTo }: PlatformConnectRowProps) {
  const noteId = useId();
  const { connection, platform, state } = account;
  const isUnavailable = state === 'not_set_up';
  const { label, words } = findAccountAction(account);
  const note = isUnavailable ? notSetUp : (connection?.accountName ?? connectNotes[platform]);
  return (
    <PlatformRow
      logo={platformLogos[platform]}
      name={platformLabels[platform]}
      note={note}
      noteId={noteId}
      action={
        state === 'connected' ? (
          <span className={classes['state']}>Connected</span>
        ) : (
          <ConnectButton
            platform={platform}
            returnTo={returnTo}
            label={label}
            describedBy={isUnavailable ? noteId : undefined}
            isUnavailable={isUnavailable}
          >
            {words}
          </ConnectButton>
        )
      }
    />
  );
}

type PlatformConnectRowsProps = { accounts: readonly PlatformConnection[]; returnTo: string };

export function PlatformConnectRows({ accounts, returnTo }: PlatformConnectRowsProps) {
  return (
    <div className={classes['root']}>
      <div className={classes['rows']}>
        {accounts.map((account) => (
          <PlatformConnectRow key={account.platform} account={account} returnTo={returnTo} />
        ))}
      </div>
      {accounts.every(({ state }) => state === 'not_set_up') && (
        <p className={classes['help']}>
          Ad platforms need to be set up by whoever runs this server.
        </p>
      )}
    </div>
  );
}
