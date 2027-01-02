import { platformLabels } from '@swift-wing/shared';
import type { AdPlatform, SignInAccounts } from '@swift-wing/shared';
import { Button, Dialog, Icon, OptionList, SearchField, Skeleton } from '@swift-wing/ui';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Form, useNavigation, useSubmit } from 'react-router';
import { DialogError } from '../settings/dialog-error.tsx';
import classes from './account-chooser.module.css';
import { ConnectButton } from './connect-button.tsx';
import {
  describeAccounts,
  describeLostAccount,
  describeNoAccounts,
  describePowers,
  describeReplacing,
  findFirstChoice,
  termsAddress,
} from './describe-choice.ts';
import { ReplacingWarning } from './replacing-warning.tsx';

const mostWithoutSearch = 6;

function showStart(list: HTMLElement) {
  const row = list.querySelector(':checked')?.closest('label');
  if (row) {
    const hidden = row.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
    list.scrollTop += Math.max(0, hidden);
  }
  const start = list.closest('form')?.querySelector('[type="search"], :checked');
  start?.scrollIntoView({ block: 'nearest' });
}

function Powers({ platform }: { platform: AdPlatform }) {
  const id = useId();
  const { can, cannot } = describePowers(platform);
  return (
    <section aria-labelledby={id} className={classes['powers']}>
      <h3 id={id}>What Swiftwing can do</h3>
      <ul role="list">
        {can.map((words) => (
          <li key={words}>
            <Icon name="check" size={14} />
            {words}
          </li>
        ))}
        <li data-soft>
          <Icon name="dash" size={14} />
          {cannot}
        </li>
      </ul>
    </section>
  );
}

type AccountListProps = {
  chosen: string | null;
  label: string;
  offer: SignInAccounts;
  onChoose: (id: string) => void;
};

function AccountList({ chosen, label, offer, onChoose }: AccountListProps) {
  const [search, setSearch] = useState('');
  const [first] = useState(chosen);
  const list = useRef<HTMLDivElement>(null);
  const wanted = search.trim().toLocaleLowerCase();
  const isLong = offer.accounts.length > mostWithoutSearch;
  const shown = offer.accounts.filter(({ id, name }) =>
    `${name} ${id}`.toLocaleLowerCase().includes(wanted),
  );
  useEffect(() => {
    if (list.current) {
      showStart(list.current);
    }
  }, []);
  useEffect(() => {
    if (chosen !== first) {
      list.current?.querySelector(':checked')?.scrollIntoView({ block: 'nearest' });
    }
  }, [chosen, first]);
  return (
    <>
      {isLong && (
        <SearchField
          label="Search accounts"
          placeholder="Search accounts"
          value={search}
          onChange={setSearch}
        />
      )}
      <div ref={list} className={classes['accounts']} data-long={isLong ? true : undefined}>
        <OptionList
          label={label}
          name="accountId"
          value={chosen}
          onChange={onChoose}
          options={describeAccounts(shown)}
        />
        {shown.length === 0 && <p>No account matches this.</p>}
      </div>
      {offer.accounts.some(({ unusable }) => unusable === 'terms_not_accepted') && (
        <p>
          <a href={termsAddress} target="_blank" rel="noreferrer">
            Open Meta&apos;s Custom Audience terms
          </a>
        </p>
      )}
    </>
  );
}

type ChooserFrameProps = {
  children: ReactNode;
  title: string;
  isBusy?: boolean;
  note?: string | undefined;
  action?: ReactNode;
};

function useCancel() {
  const submit = useSubmit();
  return () =>
    void submit({ intent: 'cancel' }, { method: 'post', preventScrollReset: true, replace: true });
}

function ChooserFrame({ action, children, isBusy = false, note, title }: ChooserFrameProps) {
  const cancel = useCancel();
  return (
    <Dialog
      isOpen
      title={title}
      note={note}
      isBusy={isBusy}
      onClose={cancel}
      actions={
        <>
          <Button onClick={cancel} disabled={isBusy}>
            Cancel
          </Button>
          {action}
        </>
      }
    >
      {children}
    </Dialog>
  );
}

export function LoadingChooser() {
  return (
    <ChooserFrame title="Choose an ad account">
      <div role="status" aria-label="Loading the accounts" className={classes['loading']}>
        {['first', 'second', 'third'].map((key) => (
          <Skeleton key={key} width="100%" height="2.25rem" />
        ))}
      </div>
    </ChooserFrame>
  );
}

export function FailedChooser({ error }: { error: string }) {
  return (
    <ChooserFrame title="Choose an ad account">
      <p className={classes['words']}>{error}</p>
    </ChooserFrame>
  );
}

type AccountChooserProps = {
  error: string | undefined;
  offer: SignInAccounts;
  returnTo: string;
};

export function AccountChooser({ error, offer, returnTo }: AccountChooserProps) {
  const { accounts, personName, platform } = offer;
  const formId = useId();
  const newsId = useId();
  const [chosen, setChosen] = useState(findFirstChoice(offer));
  const isConnecting = useNavigation().formData?.get('intent') === 'connect';
  const title = `Choose a ${platformLabels[platform]} ad account`;
  const lost = describeLostAccount(offer);
  const replacing = describeReplacing(offer, chosen);
  const warningId = replacing === undefined ? undefined : newsId;
  const isEmpty = accounts.length === 0;
  return (
    <ChooserFrame
      title={title}
      note={personName === null ? undefined : `Signed in as ${personName}`}
      isBusy={isConnecting}
      action={
        chosen === null ? (
          <ConnectButton platform={platform} returnTo={returnTo}>
            Use another person
          </ConnectButton>
        ) : (
          <Button
            type="submit"
            form={formId}
            variant="primary"
            isBusy={isConnecting}
            aria-describedby={warningId}
          >
            {isConnecting ? 'Connecting' : 'Connect account'}
          </Button>
        )
      }
    >
      {isEmpty ? (
        <p className={classes['words']}>{describeNoAccounts(platform)}</p>
      ) : (
        <>
          {lost !== undefined && <p className={classes['words']}>{lost}</p>}
          <div role="group" aria-label="Ad accounts" aria-describedby={warningId}>
            <Form
              id={formId}
              method="post"
              replace
              preventScrollReset
              className={classes['form']}
              aria-busy={isConnecting}
            >
              <input type="hidden" name="intent" value="connect" />
              <AccountList label={title} offer={offer} chosen={chosen} onChoose={setChosen} />
            </Form>
          </div>
          <ReplacingWarning id={newsId} words={replacing} />
          <Powers platform={platform} />
        </>
      )}
      <DialogError error={isConnecting ? undefined : error} />
    </ChooserFrame>
  );
}
