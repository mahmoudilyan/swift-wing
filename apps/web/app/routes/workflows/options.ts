import { data } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { workflowOptionKinds } from '../../workflows/workflow-options.ts';
import type { Route } from './+types/options';

export async function loader(args: Route.LoaderArgs) {
  const kind = workflowOptionKinds.find(({ name }) => name === args.params.kind);
  if (kind === undefined) {
    throw data({ error: 'Nothing is here.' }, { status: 404 });
  }
  const options = await loadFromApi(args, {
    path: `${kind.path}${args.url.search}`,
    schema: kind.schema,
  });
  return Response.json(options, { headers: { 'cache-control': 'no-store' } });
}
