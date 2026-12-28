import { leftOutRowsSchema } from '@swift-wing/shared';
import { loadFromApi } from '../../call-api.server.ts';
import { describeAttachment, writeLeftOut } from '../../lists/import/write-left-out.ts';
import type { Route } from './+types/left-out';

export async function loader(args: Route.LoaderArgs) {
  const leftOut = await loadFromApi(args, {
    path: `/imports/${encodeURIComponent(args.params.importId)}/left-out`,
    schema: leftOutRowsSchema,
  });
  return new Response(writeLeftOut(leftOut), {
    headers: {
      'cache-control': 'no-store',
      'content-disposition': describeAttachment(leftOut.fileName),
      'content-type': 'text/csv; charset=utf-8',
    },
  });
}
