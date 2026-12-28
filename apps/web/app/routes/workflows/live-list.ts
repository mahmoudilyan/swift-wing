import { workflowListSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import { readWorkflowView, writeWorkflowView } from '../../workflows/list/workflow-view.ts';
import type { Route } from './+types/live-list';

export async function loader(args: Route.LoaderArgs) {
  const view = readWorkflowView(args.url.searchParams);
  const path = `/workflows?${writeWorkflowView(view).toString()}`;
  const page = await loadFromApi(args, { path, schema: workflowListSchema });
  return Response.json(page, { headers: { 'cache-control': 'no-store' } });
}
