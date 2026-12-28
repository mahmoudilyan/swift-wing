import { signalFeedSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import { readSignalView, writeSignalView } from '../../signals/signal-view.ts';
import type { Route } from './+types/live';

export async function loader(args: Route.LoaderArgs) {
  const query = writeSignalView(readSignalView(args.url.searchParams)).toString();
  const feed = await loadFromApi(args, { path: `/signals?${query}`, schema: signalFeedSchema });
  return Response.json(feed, { headers: { 'cache-control': 'no-store' } });
}
