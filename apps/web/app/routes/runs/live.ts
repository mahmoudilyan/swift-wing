import { runRecordSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import type { Route } from './+types/live';

export async function loader(args: Route.LoaderArgs) {
  const path = `/runs/${encodeURIComponent(args.params.runId)}`;
  const run = await loadFromApi(args, { path, schema: runRecordSchema });
  return Response.json(run, { headers: { 'cache-control': 'no-store' } });
}
