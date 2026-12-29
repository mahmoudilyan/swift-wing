import type { PlatformConnection } from '@swift-wing/shared';
import { Button, PlatformRow, RowLink, SettingPart, StatusBadge } from '@swift-wing/ui';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ConnectButton } from '../connect/connect-button.tsx';
import { findAccountAction } from '../connect/describe-accounts.ts';
import { integrationsAddress } from './describe-integrations.ts';
import type { IntegrationGroup, IntegrationRow } from './describe-integrations.ts';
import classes from './integrations.module.css';

type RowProps = { row: IntegrationRow; isOpen: boolean };
type AccountActionProps = {
  account: PlatformConnection;
  noteId: string;
  onWaiting: (isWaiting: boolean) => void;
};

function AccountAction({ account, noteId, onWaiting }: AccountActionProps) {
  const { label, words } = findAccountAction(account);
  const isUnavailable = account.state === 'not_set_up';
  return (
    <ConnectButton
      platform={account.platform}
      returnTo={integrationsAddress}
      label={label}
      describedBy={isUnavailable ? noteId : undefined}
      isUnavailable={isUnavailable}
      onWaiting={onWaiting}
    >
      {words}
    </ConnectButton>
  );
}

function RowEnd({ row, ...rest }: Omit<AccountActionProps, 'account'> & { row: IntegrationRow }) {
  const { account, action, address, state } = row;
  if (account !== undefined && state === undefined) {
    return <AccountAction account={account} {...rest} />;
  }
  if (action !== undefined && address !== null) {
    return (
      <Button component={Link} to={address} aria-label={action.label} preventScrollReset>
        {action.words}
      </Button>
    );
  }
  return state !== undefined && <StatusBadge status={state.status}>{state.words}</StatusBadge>;
}

function Row({ isOpen, row }: RowProps) {
  const noteId = useId();
  const [isWaiting, setIsWaiting] = useState(false);
  const { address, icon, isFailed, isLocked, logo, name, note } = row;
  const shown = isWaiting ? 'Finish signing in, in the other window' : note;
  return (
    <PlatformRow
      {...(logo === undefined ? { icon } : { logo })}
      name={name}
      note={shown}
      noteId={noteId}
      isFailed={isFailed === true && !isWaiting}
      isLocked={isLocked}
      isSelected={isOpen}
      link={
        address === null
          ? undefined
          : (children) => (
              <RowLink
                component={Link}
                to={address}
                preventScrollReset
                aria-describedby={noteId}
                aria-current={isOpen ? 'true' : undefined}
              >
                {children}
              </RowLink>
            )
      }
      action={<RowEnd row={row} noteId={noteId} onWaiting={setIsWaiting} />}
    />
  );
}

type IntegrationRowsProps = { groups: readonly IntegrationGroup[]; openSlug: string | undefined };

export function IntegrationRows({ groups, openSlug }: IntegrationRowsProps) {
  return groups.map(({ note, rows, title }) => (
    <SettingPart key={title} title={title} note={note} width={880}>
      <div className={classes['rows']}>
        {rows.map((row) => (
          <Row key={row.slug} row={row} isOpen={row.slug === openSlug} />
        ))}
      </div>
    </SettingPart>
  ));
}
