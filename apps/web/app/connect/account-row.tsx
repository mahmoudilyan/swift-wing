import { platformLabels } from '@swift-wing/shared';
import type { PlatformConnection } from '@swift-wing/shared';
import { Button, PlatformRow } from '@swift-wing/ui';
import { useId } from 'react';
import type { Moments } from '../describe-time.ts';
import classes from './account-row.module.css';
import { ConnectButton } from './connect-button.tsx';
import { describeSignInAgain } from './connect-names.ts';
import { describeAccountRow, findAccountAction, findSignInEnd } from './describe-accounts.ts';
import { platformLogos } from './platform-logos.ts';
import { accountsAddress } from './sign-in-end.ts';

type AccountRowProps = {
  account: PlatformConnection;
  moments: Moments;
  onDisconnect: (connectionId: string) => void;
};

export function AccountRow({ account, moments, onDisconnect }: AccountRowProps) {
  const noteId = useId();
  const { connection, platform, state } = account;
  const { isFailed, note } = describeAccountRow(account, moments);
  const endsSoon = findSignInEnd(account, moments) !== null;
  const needsSignIn = state !== 'connected' || endsSoon;
  const isUnavailable = state === 'not_set_up';
  const { label, words } = endsSoon
    ? { label: describeSignInAgain(platform), words: 'Sign in again' }
    : findAccountAction(account);
  const canDisconnect = connection !== null && !isUnavailable;
  return (
    <PlatformRow
      logo={platformLogos[platform]}
      name={platformLabels[platform]}
      note={note}
      noteId={noteId}
      isFailed={isFailed}
      action={
        <div
          className={classes['actions']}
          data-double={canDisconnect && needsSignIn ? true : undefined}
        >
          {canDisconnect && (
            <Button
              variant={needsSignIn ? 'quiet' : 'default'}
              aria-label={`Disconnect ${platformLabels[platform]}`}
              onClick={() => {
                onDisconnect(connection.id);
              }}
            >
              Disconnect
            </Button>
          )}
          {needsSignIn && (
            <ConnectButton
              platform={platform}
              returnTo={accountsAddress}
              label={label}
              describedBy={isUnavailable ? noteId : undefined}
              isUnavailable={isUnavailable}
            >
              {words}
            </ConnectButton>
          )}
        </div>
      }
    />
  );
}
