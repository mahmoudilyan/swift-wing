import { liveLeadsSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import type { Route } from './+types/live';

export async function loader(args: Route.LoaderArgs) {
  const path = `/lists/${encodeURIComponent(args.params.listId)}/live${args.url.search}`;
  const answer = await loadFromApi(args, { path, schema: liveLeadsSchema });
  return Response.json(answer, { headers: { 'cache-control': 'no-store' } });
}
