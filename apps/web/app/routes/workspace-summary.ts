import { workspaceSummarySchema } from '@swift-wing/shared';
import { loadFromApi } from '../call-api.server.ts';
import type { Route } from './+types/workspace-summary';

export async function loader(args: Route.LoaderArgs) {
  const summary = await loadFromApi(args, { path: '/workspace', schema: workspaceSummarySchema });
  return Response.json(summary, { headers: { 'cache-control': 'no-store' } });
}
