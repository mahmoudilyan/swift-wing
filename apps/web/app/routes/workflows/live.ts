import { workflowDetailSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import type { Route } from './+types/live';

export async function loader(args: Route.LoaderArgs) {
  const path = `/workflows/${encodeURIComponent(args.params.workflowId)}`;
  const workflow = await loadFromApi(args, { path, schema: workflowDetailSchema });
  return Response.json(workflow, { headers: { 'cache-control': 'no-store' } });
}
