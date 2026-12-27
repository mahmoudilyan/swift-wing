import { runPageSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import { readPage } from '../../read-page.ts';
import type { Route } from './+types/live-page';

export async function loader(args: Route.LoaderArgs) {
  const path = `/runs?page=${readPage(args.request)}`;
  const page = await loadFromApi(args, { path, schema: runPageSchema });
  return Response.json(page, { headers: { 'cache-control': 'no-store' } });
}
