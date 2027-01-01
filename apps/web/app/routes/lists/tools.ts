import { toolChoicesSchema } from '@swift-wing/shared';
import { submitToApi } from '../../call-api.server.ts';
import type { Route } from './+types/tools';

export async function loader(args: Route.LoaderArgs) {
  const text = args.url.searchParams.get('text') ?? '';
  const answer = await submitToApi(args, {
    failure: 'We could not look up the tools.',
    method: 'GET',
    path: `/tools?${new URLSearchParams({ text }).toString()}`,
    schema: toolChoicesSchema,
    init: { signal: args.request.signal },
  });
  return Response.json(answer, { headers: { 'cache-control': 'no-store' } });
}
