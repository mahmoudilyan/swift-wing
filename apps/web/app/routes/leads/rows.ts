import { leadPageSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import type { Route } from './+types/rows';

export async function loader(args: Route.LoaderArgs) {
  const path = `/lists/${encodeURIComponent(args.params.listId)}/rows${args.url.search}`;
  const page = await loadFromApi(args, { path, schema: leadPageSchema });
  return Response.json(page, { headers: { 'cache-control': 'no-store' } });
}
