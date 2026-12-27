import { returnToSchema, startedSignInSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import { submitToApi, writeJson } from '../../call-api.server.ts';
import {
  endSignIn,
  leaveForPlatform,
  privateHeaders,
  requirePlatformName,
} from '../../connect/end-sign-in.server.ts';
import { accountsAddress, readSignInProblem } from '../../connect/sign-in-end.ts';
import type { Route } from './+types/start';

export function loader() {
  return redirect(accountsAddress, { headers: privateHeaders });
}

export async function action(args: Route.ActionArgs) {
  const { params, request } = args;
  const platform = requirePlatformName(params);
  const form = await request.formData();
  const isOwnWindow = form.get('window') === 'own';
  const returnTo = returnToSchema.safeParse(form.get('returnTo')).data ?? accountsAddress;
  const { code, error, value } = await submitToApi(args, {
    failure: 'The sign-in did not start',
    path: `/connections/${platform}/sign-ins`,
    schema: startedSignInSchema,
    init: writeJson({ returnTo }),
  });
  return error === undefined
    ? leaveForPlatform(request, value.url, isOwnWindow)
    : endSignIn(
        request,
        { platform, outcome: 'failed', problem: readSignInProblem(code), returnTo },
        isOwnWindow,
      );
}
