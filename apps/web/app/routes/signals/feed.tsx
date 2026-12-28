import { signalFeedSchema, signalOptionsSchema, trackedSignalsSchema } from '@swift-wing/shared';
import { Page } from '@swift-wing/ui';
import { Outlet } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { FeedPage } from '../../signals/feed-page.tsx';
import { NoSignals } from '../../signals/no-signals.tsx';
import { readSignalView, writeSignalView } from '../../signals/signal-view.ts';
import { EmptySignalsBar } from '../../signals/signals-bar.tsx';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/feed';

export function meta() {
  return [{ title: 'Signals | Swiftwing' }];
}

async function loadWays(args: Route.LoaderArgs) {
  const [{ signals }, { kinds }] = await Promise.all([
    loadFromApi(args, { path: '/signals/tracked', schema: trackedSignalsSchema }),
    loadFromApi(args, { path: '/signals/options', schema: signalOptionsSchema }),
  ]);
  return signals.length === 0 ? kinds : null;
}

export async function loader(args: Route.LoaderArgs) {
  const view = readSignalView(args.url.searchParams);
  const feed = await loadFromApi(args, {
    path: `/signals?${writeSignalView(view).toString()}`,
    schema: signalFeedSchema,
  });
  return {
    feed,
    ways: feed.total === 0 ? await loadWays(args) : null,
    loadedAt: Date.now(),
    view,
  };
}

export default function Signals({ loaderData }: Route.ComponentProps) {
  const { feed, loadedAt, view, ways } = loaderData;
  const moments = useMoments(loadedAt);
  return (
    <Page>
      {ways === null ? (
        <FeedPage loaded={feed} moments={moments} view={view}>
          <Outlet context={moments} />
        </FeedPage>
      ) : (
        <>
          <EmptySignalsBar />
          <NoSignals kinds={ways} />
        </>
      )}
    </Page>
  );
}
