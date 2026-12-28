import { loadLists } from '../../lists/load-lists.server.ts';
import type { Route } from './+types/live';

export async function loader(args: Route.LoaderArgs) {
  return Response.json(await loadLists(args), { headers: { 'cache-control': 'no-store' } });
}
