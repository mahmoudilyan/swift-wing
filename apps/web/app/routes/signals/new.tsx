import { signalOptionsSchema } from '@swift-wing/shared';
import { Button, CrumbLink, EmptyState, Page, PageBar } from '@swift-wing/ui';
import { randomUUID } from 'node:crypto';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { data, Link, useNavigate } from 'react-router';
import { LeaveDialog } from '../../ads/leave-dialog.tsx';
import { loadFromApi } from '../../call-api.server.ts';
import { ConnectButton } from '../../connect/connect-button.tsx';
import { ConnectMessages } from '../../connect/connect-messages.tsx';
import { calendlyReach } from '../../connect/describe-accounts.ts';
import { describeConnect } from '../../connect/connect-names.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import { findKind, signalKindPlaces } from '../../signals/describe-signals.ts';
import { loadFormSites } from '../../signals/load-form-sites.server.ts';
import { sendSignalCommand } from '../../signals/signal-commands.ts';
import { startSignalDraft } from '../../signals/signal-draft.ts';
import { SignalFormPage } from '../../signals/signal-form-page.tsx';
import {
  feedAddress,
  newSignalAddress,
  scriptAddress,
  trackedAddress,
} from '../../signals/signals-bar.tsx';
import classes from '../../signals/signals.module.css';
import { ThenPart } from '../../signals/then-part.tsx';
import { useSignalForm } from '../../signals/use-signal-form.ts';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/new';

export const handle: PageHandle = { hidesPhoneTabs: true };

export function meta({ loaderData: { kind } }: Route.MetaArgs) {
  return [{ title: `New signal, ${signalKindPlaces[kind].title} | Swiftwing` }];
}

export async function loader(args: Route.LoaderArgs) {
  const kind = findKind(args.params.kind);
  if (kind === undefined) {
    throw data(null, { status: 404 });
  }
  const [options, formSites] = await Promise.all([
    loadFromApi(args, { path: '/signals/options', schema: signalOptionsSchema }),
    loadFormSites(args, kind),
  ]);
  return data(
    { formSites, kind, loadedAt: Date.now(), options, requestId: randomUUID() },
    { headers: { 'cache-control': 'no-store' } },
  );
}

type LoaderData = Route.ComponentProps['loaderData'];

type Needs = NonNullable<LoaderData['options']['kinds'][number]['needs']>;
type MissingPartProps = Pick<LoaderData, 'kind'> & { needs: Needs };

function writeAddress(kind: LoaderData['kind']) {
  return `${newSignalAddress}/${signalKindPlaces[kind].slug}`;
}

function describeMissing({ kind, needs }: MissingPartProps) {
  switch (needs) {
    case 'website':
      return {
        title: 'Set up the website script first',
        text: 'One line of code on your website tells Swiftwing about visits and forms.',
        link: { to: scriptAddress, words: 'Set up the script' },
      };
    case 'list':
      return {
        title: 'Make a list first',
        text: signalKindPlaces[kind].listUse,
        link: { to: '/lists/new', words: 'New list' },
      };
    case 'calendly':
      return {
        title: 'Connect Calendly first',
        text: `Swiftwing sees who books or cancels a meeting, and when it starts. It changes nothing in Calendly. ${calendlyReach}.`,
      };
    case 'server':
      return {
        title: 'Calendly is not set up on this server',
        text: 'The person who runs this server can set it up.',
        link: { to: newSignalAddress, words: 'Choose another signal' },
      };
  }
}

function MissingPart(props: MissingPartProps) {
  const { link, text, title } = describeMissing(props);
  return (
    <div className={classes['empty']}>
      <EmptyState
        title={title}
        actions={
          link === undefined ? (
            <ConnectButton platform="calendly" returnTo={writeAddress(props.kind)}>
              {describeConnect('calendly')}
            </ConnectButton>
          ) : (
            <Button variant="primary" component={Link} to={link.to}>
              {link.words}
            </Button>
          )
        }
      >
        {text}
      </EmptyState>
    </div>
  );
}

function NewSignal({ formSites, kind, loadedAt, options, requestId }: LoaderData) {
  const address = writeAddress(kind);
  const navigate = useNavigate();
  const moments = useMoments(loadedAt);
  const [sentId] = useState(requestId);
  const [start] = useState(() => startSignalDraft(kind, options));
  const [isDone, setIsDone] = useState(false);
  const form = useSignalForm({
    formSites,
    options,
    start,
    send: (signal) =>
      sendSignalCommand({ intent: 'create', signal: { ...signal, requestId: sentId } }),
    onSent: () => {
      flushSync(() => {
        setIsDone(true);
      });
      void navigate(`${trackedAddress}?done=made`);
    },
  });
  return (
    <>
      <SignalFormPage
        form={form}
        moments={moments}
        returnTo={address}
        then={<ThenPart form={form} moments={moments} returnTo={address} />}
        words="Start tracking"
        busyWords="Starting"
        note={signalKindPlaces[kind].fromNow}
      />
      <LeaveDialog
        base={address}
        isChanged={form.isChanged && !isDone}
        title="Leave without tracking this?"
      />
    </>
  );
}

export default function NewSignalPage({ loaderData }: Route.ComponentProps) {
  const { kind, options } = loaderData;
  const needs = options.kinds.find((option) => option.kind === kind)?.needs ?? null;
  return (
    <Page>
      <PageBar
        title={signalKindPlaces[kind].title}
        parent={
          <CrumbLink component={Link} to={newSignalAddress}>
            New signal
          </CrumbLink>
        }
        actions={
          <Button variant="quiet" component={Link} to={feedAddress}>
            Discard
          </Button>
        }
      />
      <ConnectMessages />
      {needs === null ? (
        <NewSignal key={kind} {...loaderData} />
      ) : (
        <MissingPart kind={kind} needs={needs} />
      )}
    </Page>
  );
}
