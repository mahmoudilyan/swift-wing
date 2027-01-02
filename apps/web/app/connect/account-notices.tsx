import type { PlatformConnection } from '@swift-wing/shared';
import { Notice } from '@swift-wing/ui';
import type { Moments } from '../describe-time.ts';
import { ConnectButton } from './connect-button.tsx';
import { findAccountNotice } from './describe-accounts.ts';
import type { LeavingPeople } from './describe-accounts.ts';

type AccountNoticesProps = {
  accounts: readonly PlatformConnection[];
  moments: Moments;
  returnTo: string;
  targets?: readonly LeavingPeople[];
};

export function AccountNotices({ accounts, moments, returnTo, targets }: AccountNoticesProps) {
  return accounts.map((account) => {
    const notice = findAccountNotice(account, moments, targets);
    return (
      notice !== undefined && (
        <Notice
          key={notice.platform}
          tone={notice.tone}
          title={notice.title}
          action={
            <ConnectButton platform={notice.platform} returnTo={returnTo}>
              {notice.action}
            </ConnectButton>
          }
        >
          {notice.text}
        </Notice>
      )
    );
  });
}
