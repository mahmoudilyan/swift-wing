import { workflowTestSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import type { Route } from './+types/test';

export async function loader(args: Route.LoaderArgs) {
  const path = `/workflow-tests/${encodeURIComponent(args.params.testId)}`;
  const test = await loadFromApi(args, { path, schema: workflowTestSchema });
  return Response.json(test, { headers: { 'cache-control': 'no-store' } });
}
