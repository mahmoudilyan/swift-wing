import { trackedSignalsSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import type { Route } from './+types/live-tracked';

export async function loader(args: Route.LoaderArgs) {
  const tracked = await loadFromApi(args, {
    path: '/signals/tracked',
    schema: trackedSignalsSchema,
  });
  return Response.json(tracked, { headers: { 'cache-control': 'no-store' } });
}
