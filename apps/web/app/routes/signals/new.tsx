import { signalOptionsSchema } from '@swift-wing/shared';
import { Button, CrumbLink, EmptyState, Page, PageBar } from '@swift-wing/ui';
import { randomUUID } from 'node:crypto';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { data, Link, useNavigate } from 'react-router';
import { LeaveDialog } from '../../ads/leave-dialog.tsx';
import { loadFromApi } from '../../call-api.server.ts';
import { ConnectMessages } from '../../connect/connect-messages.tsx';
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

function MissingPart({ needs }: { needs: 'website' | 'list' }) {
  const isWebsite = needs === 'website';
  return (
    <div className={classes['empty']}>
      <EmptyState
        title={isWebsite ? 'Set up the website script first' : 'Make a list first'}
        actions={
          <Button variant="primary" component={Link} to={isWebsite ? scriptAddress : '/lists/new'}>
            {isWebsite ? 'Set up the script' : 'New list'}
          </Button>
        }
      >
        {isWebsite
          ? 'One line of code on your website tells Swiftwing about visits and forms.'
          : 'Swiftwing checks the websites of the companies in a list.'}
      </EmptyState>
    </div>
  );
}

function NewSignal({ formSites, kind, loadedAt, options, requestId }: LoaderData) {
  const address = `${newSignalAddress}/${signalKindPlaces[kind].slug}`;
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
        then={<ThenPart form={form} moments={moments} returnTo={address} />}
        words="Start tracking"
        busyWords="Starting"
        note={
          kind === 'technology_changed'
            ? 'It counts from now. The first check of a website is only the start to compare with.'
            : 'It counts from now. Past visits stay as they are.'
        }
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
      {needs === null ? <NewSignal key={kind} {...loaderData} /> : <MissingPart needs={needs} />}
    </Page>
  );
}
