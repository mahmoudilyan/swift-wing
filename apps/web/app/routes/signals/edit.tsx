import { signalOptionsSchema, trackedSignalsSchema } from '@swift-wing/shared';
import { Button, CrumbLink, Page, PageBar, Switch } from '@swift-wing/ui';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { data, Link, useNavigate, useRevalidator } from 'react-router';
import classes from '../../ads/audience-form.module.css';
import { LeaveDialog } from '../../ads/leave-dialog.tsx';
import { loadFromApi } from '../../call-api.server.ts';
import { ConfirmDialog } from '../../components/confirm-dialog.tsx';
import { ConnectMessages } from '../../connect/connect-messages.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import { loadFormSites } from '../../signals/load-form-sites.server.ts';
import { sendSignalCommand } from '../../signals/signal-commands.ts';
import { readSignalDraft } from '../../signals/signal-draft.ts';
import { SignalFormPage } from '../../signals/signal-form-page.tsx';
import { FailedNotice, feedAddress, trackedAddress } from '../../signals/signals-bar.tsx';
import { EditedAsWorkflow, ThenPart } from '../../signals/then-part.tsx';
import { useSignalForm } from '../../signals/use-signal-form.ts';
import { useSignalSwitches } from '../../signals/use-signal-switches.ts';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/edit';

export const handle: PageHandle = { hidesPhoneTabs: true };

export function meta({ loaderData: { signal } }: Route.MetaArgs) {
  return [{ title: `${signal.name} | Swiftwing` }];
}

export async function loader(args: Route.LoaderArgs) {
  const [{ signals }, options] = await Promise.all([
    loadFromApi(args, { path: '/signals/tracked', schema: trackedSignalsSchema }),
    loadFromApi(args, { path: '/signals/options', schema: signalOptionsSchema }),
  ]);
  const signal = signals.find(({ id }) => id === args.params.signalId);
  if (signal === undefined) {
    throw data(null, { status: 404 });
  }
  const formSites = await loadFormSites(args, signal.kind);
  return { formSites, loadedAt: Date.now(), options, signal };
}

type SignalProps = Pick<Route.ComponentProps['loaderData'], 'signal'>;

function DeletePart({ signal, onDeleted }: SignalProps & { onDeleted: () => void }) {
  const [isAsking, setIsAsking] = useState(false);
  async function remove() {
    const { error } = await sendSignalCommand({ intent: 'delete', signalId: signal.id });
    if (error === undefined) {
      onDeleted();
    }
    return error ?? null;
  }
  return (
    <div className={classes['delete']}>
      <Button
        onClick={() => {
          setIsAsking(true);
        }}
      >
        Delete signal
      </Button>
      {isAsking && (
        <ConfirmDialog
          title="Delete this signal?"
          button="Delete signal"
          busyButton="Deleting"
          isDanger
          onConfirm={remove}
          onClose={() => {
            setIsAsking(false);
          }}
        >
          Swiftwing stops watching for <bdi>{signal.name}</bdi>, and its workflow is turned off.
          Companies it found stay in your list.
        </ConfirmDialog>
      )}
    </div>
  );
}

function useSwitchPart(signal: SignalProps['signal']) {
  const { revalidate } = useRevalidator();
  const switches = useSignalSwitches(revalidate);
  return {
    problem: switches.problem,
    control: (
      <Switch
        label={`${signal.name} in use`}
        checked={switches.isOn(signal)}
        isBusy={switches.isTurning(signal.id)}
        onChange={(enabled) => void switches.turn(signal.id, enabled)}
      />
    ),
  };
}

function EditSignal({ formSites, loadedAt, options, signal }: Route.ComponentProps['loaderData']) {
  const address = `${feedAddress}/${signal.id}`;
  const navigate = useNavigate();
  const moments = useMoments(loadedAt);
  const [start] = useState(() => readSignalDraft(signal, options));
  const [isDone, setIsDone] = useState(false);
  const leave = (done: 'saved' | 'deleted') => {
    flushSync(() => {
      setIsDone(true);
    });
    void navigate(`${trackedAddress}?done=${done}`);
  };
  const form = useSignalForm({
    formSites,
    options,
    start,
    send: (changed) => sendSignalCommand({ intent: 'save', signalId: signal.id, signal: changed }),
    onSent: () => {
      leave('saved');
    },
  });
  return (
    <>
      <SignalFormPage
        form={form}
        moments={moments}
        returnTo={address}
        then={
          signal.isDetached ? (
            <EditedAsWorkflow workflow={signal.workflow} />
          ) : (
            <ThenPart form={form} moments={moments} returnTo={address} />
          )
        }
        words="Save"
        busyWords="Saving"
        note="It counts from now. Past signals stay as they are."
        end={
          <DeletePart
            signal={signal}
            onDeleted={() => {
              leave('deleted');
            }}
          />
        }
      />
      <LeaveDialog
        base={address}
        isChanged={form.isChanged && !isDone}
        title="Leave without saving?"
      />
    </>
  );
}

export default function EditSignalPage({ loaderData }: Route.ComponentProps) {
  const { signal } = loaderData;
  const { control, problem } = useSwitchPart(signal);
  return (
    <Page>
      <PageBar
        title={signal.name}
        parent={
          <CrumbLink component={Link} to={trackedAddress}>
            Signals
          </CrumbLink>
        }
        actions={
          <>
            {control}
            <Button variant="quiet" component={Link} to={trackedAddress}>
              Cancel
            </Button>
          </>
        }
        phoneAction={control}
      />
      <ConnectMessages />
      {problem !== null && <FailedNotice title={problem} />}
      <EditSignal key={signal.id} {...loaderData} />
    </Page>
  );
}
