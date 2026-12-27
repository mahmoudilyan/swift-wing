import { leadDetailSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import { leadPath } from '../../leads/lead-path.server.ts';
import type { Route } from './+types/lead-detail';

export async function loader(args: Route.LoaderArgs) {
  const detail = await loadFromApi(args, { path: leadPath(args.params), schema: leadDetailSchema });
  return Response.json(detail, { headers: { 'cache-control': 'no-store' } });
}
