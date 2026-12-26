import { importPreviewSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import { forwardBody, submitToApi } from '../../call-api.server.ts';
import type { Route } from './+types/preview';

export function loader() {
  return redirect('/tables/new');
}

export function action(args: Route.ActionArgs) {
  return submitToApi(args, {
    path: '/sheets/imports/preview',
    schema: importPreviewSchema,
    init: forwardBody(args.request),
  });
}
