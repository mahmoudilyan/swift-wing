import { workflowFailuresSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import { readPage } from '../../read-page.ts';
import type { Route } from './+types/failures';

export async function loader(args: Route.LoaderArgs) {
  const { stepId, workflowId } = args.params;
  const step = `/workflows/${encodeURIComponent(workflowId)}/steps/${encodeURIComponent(stepId)}`;
  const failures = await loadFromApi(args, {
    path: `${step}/failures?page=${readPage(args.request)}`,
    schema: workflowFailuresSchema,
  });
  return Response.json(failures, { headers: { 'cache-control': 'no-store' } });
}
