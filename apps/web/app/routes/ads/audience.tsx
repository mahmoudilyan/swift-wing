import {
  audienceDetailSchema,
  connectionsSchema,
  platformLabels,
  syncsSchema,
} from '@swift-wing/shared';
import type { AudienceDetail } from '@swift-wing/shared';
import { Button, CrumbLink, MatchBar, Notice, Page, PageBar, PhoneAction } from '@swift-wing/ui';
import { data, Link, Outlet, redirect, useFetcher } from 'react-router';
import { z } from 'zod';
import { AdviceCard } from '../../ads/advice-card.tsx';
import { AudienceFacts } from '../../ads/audience-facts.tsx';
import { requireAudienceId } from '../../ads/audience-id.server.ts';
import { AudienceNotices } from '../../ads/audience-notices.tsx';
import classes from '../../ads/audience-page.module.css';
import { isWaiting } from '../../ads/audience-rows.ts';
import {
  describeBar,
  describeMatchTitle,
  describeMissingEmails,
  findSyncState,
} from '../../ads/describe-audience.ts';
import { buildEmailAddress } from '../../ads/describe-estimate.ts';
import { SyncHistory } from '../../ads/sync-history.tsx';
import { loadFromApi, submitToApi } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { ConnectMessages } from '../../connect/connect-messages.tsx';
import { useLiveReload } from '../../use-live-reload.ts';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/audience';

const changeFailure = 'We could not change the audience. Check your connection and try again.';
const intentSchema = z.enum(['sync', 'pause', 'resume', 'remove', 'delete']);
type Intent = z.output<typeof intentSchema>;
const paths: Record<Intent, string> = {
  sync: 'syncs',
  pause: 'pause',
  resume: 'resume',
  remove: 'removals',
  delete: 'delete',
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData.audience.name} | Swiftwing` }];
}

export async function loader(args: Route.LoaderArgs) {
  const audienceId = requireAudienceId(args.params.audienceId);
  const { data: before } = z.uuid().safeParse(args.url.searchParams.get('before'));
  const query = before === undefined ? '' : `?before=${before}`;
  const [audience, history, { platforms }] = await Promise.all([
    loadFromApi(args, { path: `/audiences/${audienceId}`, schema: audienceDetailSchema }),
    loadFromApi(args, { path: `/audiences/${audienceId}/syncs${query}`, schema: syncsSchema }),
    loadFromApi(args, { path: '/connections', schema: connectionsSchema }),
  ]);
  const accounts = platforms.filter(({ platform }) =>
    audience.targets.some((target) => target.platform === platform),
  );
  return data(
    { accounts, audience, history, isOlder: before !== undefined, loadedAt: Date.now() },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export async function action(args: Route.ActionArgs) {
  const audienceId = requireAudienceId(args.params.audienceId);
  const form = await args.request.formData();
  const { data: intent } = intentSchema.safeParse(form.get('intent'));
  if (intent === undefined) {
    throw data(null, { status: 400 });
  }
  const { error } = await submitToApi(args, {
    failure: changeFailure,
    path: `/audiences/${audienceId}/${paths[intent]}`,
    schema: z.unknown(),
  });
  if (error !== undefined) {
    return { error };
  }
  return intent === 'delete' ? redirect('/ads?deleted=1') : null;
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(changeFailure, () => serverAction());
}

function useAudienceActions({ isPaused, ...audience }: AudienceDetail) {
  const fetcher = useFetcher<typeof action>();
  const sent = fetcher.formData?.get('intent') ?? null;
  const isIdle = fetcher.state === 'idle';
  const { canSync, isSyncing } = findSyncState({ isPaused, ...audience });
  const send = (intent: Intent) => {
    if (isIdle) {
      void fetcher.submit({ intent }, { method: 'post' });
    }
  };
  return {
    canSync,
    error: isIdle ? fetcher.data?.error : undefined,
    isChangingPause: sent === 'pause' || sent === 'resume',
    isDeleting: sent === 'delete' || sent === 'remove',
    isPaused,
    isSyncing: isSyncing || sent === 'sync',
    deleteAgain: () => {
      send('delete');
    },
    removeAgain: () => {
      send('remove');
    },
    sync: () => {
      send('sync');
    },
    togglePause: () => {
      send(isPaused ? 'resume' : 'pause');
    },
  };
}

type Actions = ReturnType<typeof useAudienceActions>;

type PauseButtonProps = { actions: Actions; size: 'action' | 'control' };

function PauseButton({ actions, size }: PauseButtonProps) {
  const { isChangingPause, isPaused, togglePause } = actions;
  return (
    <Button
      size={size}
      icon={isPaused ? 'play' : 'pause'}
      isBusy={isChangingPause}
      onClick={togglePause}
    >
      {isPaused ? 'Resume sync' : 'Pause sync'}
    </Button>
  );
}

function SyncButton({ actions, isWide = false }: { actions: Actions; isWide?: boolean }) {
  const { canSync, isSyncing, sync } = actions;
  return (
    <Button
      variant="primary"
      icon="retry"
      isWide={isWide}
      isBusy={isSyncing}
      disabled={!canSync}
      onClick={sync}
    >
      {isSyncing ? 'Syncing' : 'Sync now'}
    </Button>
  );
}

function Matched({ audience }: { audience: AudienceDetail }) {
  const { emailColumnId, list, targets } = audience;
  const missing = describeMissingEmails(audience);
  const hasList = list !== null && !list.isDeleted;
  return (
    <section className={classes['matched']}>
      <h2 className={classes['title']}>{describeMatchTitle(targets)}</h2>
      {targets.map((target) => (
        <MatchBar key={target.id} name={platformLabels[target.platform]} {...describeBar(target)} />
      ))}
      {missing !== undefined && hasList && !audience.isDeleted && (
        <AdviceCard isWide action={missing.action} to={buildEmailAddress(list.id, emailColumnId)}>
          {missing.text}
        </AdviceCard>
      )}
    </section>
  );
}

export default function Audience({ loaderData }: Route.ComponentProps) {
  const { accounts, audience, history, isOlder, loadedAt } = loaderData;
  const { isDeleted, match, name, targets } = audience;
  const moments = useMoments(loadedAt);
  const actions = useAudienceActions(audience);
  useLiveReload(targets.some(isWaiting) && !actions.isDeleting);
  return (
    <>
      <Page>
        <PageBar
          title={name}
          parent={
            <CrumbLink component={Link} to="/ads">
              Ad audiences
            </CrumbLink>
          }
          actions={
            isDeleted ? undefined : (
              <>
                <PauseButton actions={actions} size="action" />
                <SyncButton actions={actions} />
              </>
            )
          }
        />
        <ConnectMessages />
        {actions.error !== undefined && <Notice isAnnounced title={actions.error} />}
        <AudienceNotices
          accounts={accounts}
          audience={audience}
          moments={moments}
          isDeleting={actions.isDeleting}
          onDelete={actions.deleteAgain}
          onRemove={actions.removeAgain}
        />
        <div className={classes['root']}>
          <div className={classes['main']}>
            <Matched audience={audience} />
            <SyncHistory history={history} isOlder={isOlder} match={match} moments={moments} />
          </div>
          <div className={classes['side']}>
            <AudienceFacts
              audience={audience}
              moments={moments}
              phoneAction={<PauseButton actions={actions} size="control" />}
            />
          </div>
        </div>
        {!isDeleted && (
          <PhoneAction>
            <SyncButton actions={actions} isWide />
          </PhoneAction>
        )}
      </Page>
      <Outlet />
    </>
  );
}
