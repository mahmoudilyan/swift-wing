import type { AudienceDetail, PlatformConnection } from '@swift-wing/shared';
import { Button, Notice } from '@swift-wing/ui';
import { Link } from 'react-router';
import { AccountNotices } from '../connect/account-notices.tsx';
import type { Moments } from '../describe-time.ts';
import { listFailureNotices } from './describe-audience.ts';
import { canConfirm, describeUnconfirmed, isUncounted } from './describe-ticks.ts';
import { permissionId } from './permission-id.ts';

function ConfirmNotice({ audience }: { audience: AudienceDetail }) {
  const { closingCountries, id, isDeleted, list, unconfirmed } = audience;
  const canHelp = unconfirmed.length > 0 && closingCountries.length === 0;
  if (!canHelp || isDeleted || list === null) {
    return false;
  }
  if (isUncounted(unconfirmed)) {
    return (
      <Notice tone="plain" title="The leads are not counted yet">
        After the first sync, this page says if anybody needs your confirmation.
      </Notice>
    );
  }
  const words = describeUnconfirmed(unconfirmed);
  return canConfirm(unconfirmed) ? (
    <Notice
      title="Some people need your confirmation"
      action={
        <Button component={Link} to={`/ads/${id}/settings#${permissionId}`}>
          Confirm
        </Button>
      }
    >
      {words}
    </Notice>
  ) : (
    <Notice
      title="Some answers can't be confirmed"
      action={
        <Button component={Link} to={`/lists/${list.id}`}>
          Open the list
        </Button>
      }
    >
      {words}
    </Notice>
  );
}

function CompanyNotice({ audience: { id, isPaused } }: { audience: AudienceDetail }) {
  return (
    <Notice
      title="Say where your company works"
      action={
        <Button component={Link} to={`/ads/${id}/settings`}>
          Answer
        </Button>
      }
    >
      {isPaused
        ? 'The sync is paused. It adds nobody until you answer and resume it, and only people with a date when they agreed to ads stay in it.'
        : 'Until then it adds nobody, and only people with a date when they agreed to ads stay in it.'}
    </Notice>
  );
}

type AudienceNoticesProps = {
  accounts: readonly PlatformConnection[];
  audience: AudienceDetail;
  isDeleting: boolean;
  moments: Moments;
  onDelete: () => void;
  onRemove: () => void;
};

export function AudienceNotices({
  accounts,
  audience,
  isDeleting,
  moments,
  onDelete,
  onRemove,
}: AudienceNoticesProps) {
  const { hasCompanyCountries, id, isDeleted, isPaused, list, targets } = audience;
  const needsAnswer = !hasCompanyCountries && !isDeleted && list?.isDeleted === false;
  return (
    <>
      {listFailureNotices(targets).map(({ id: targetId, isRemoved, link, text, title }) => (
        <Notice
          key={targetId}
          title={title}
          action={
            isRemoved || isDeleted ? (
              <Button isBusy={isDeleting} onClick={isDeleted ? onDelete : onRemove}>
                Delete again
              </Button>
            ) : (
              link && (
                <Button component="a" href={link.to} target="_blank" rel="noreferrer">
                  {link.words}
                </Button>
              )
            )
          }
        >
          {text}
        </Notice>
      ))}
      {targets.some(({ state }) => state === 'sample_data') && (
        <Notice tone="plain" title="Sample data, not sent">
          The people on this server are made up, so no ad platform gets them.
        </Notice>
      )}
      <AccountNotices
        accounts={accounts}
        moments={moments}
        returnTo={`/ads/${id}`}
        targets={isDeleted ? [] : targets.filter(({ isRemoved }) => !isRemoved)}
      />
      {needsAnswer && <CompanyNotice audience={audience} />}
      {isPaused && !isDeleted && !needsAnswer && (
        <Notice tone="plain" title="The sync is paused">
          It adds nobody, and still takes out people who may not be sent any more.
        </Notice>
      )}
      <ConfirmNotice audience={audience} />
    </>
  );
}
