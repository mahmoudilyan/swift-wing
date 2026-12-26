import { createdSheetSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import { forwardBody, submitToApi } from '../../call-api.server.ts';
import type { Route } from './+types/import';

export function loader() {
  return redirect('/tables/new');
}

export async function action(args: Route.ActionArgs) {
  const { error, value } = await submitToApi(args, {
    path: '/sheets/imports',
    schema: createdSheetSchema,
    init: forwardBody(args.request),
  });
  if (error !== undefined) {
    return { error };
  }
  return redirect(`/tables/${value.id}/import`);
}
