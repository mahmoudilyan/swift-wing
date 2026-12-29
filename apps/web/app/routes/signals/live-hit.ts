import { signalHitDetailSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import type { Route } from './+types/live-hit';

export async function loader(args: Route.LoaderArgs) {
  const detail = await loadFromApi(args, {
    path: `/signals/hits/${encodeURIComponent(args.params.hitId)}`,
    schema: signalHitDetailSchema,
  });
  return Response.json(detail, { headers: { 'cache-control': 'no-store' } });
}
