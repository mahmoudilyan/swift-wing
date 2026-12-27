import { getAuth } from '@clerk/react-router/server';
import { completedSignInSchema, returnToSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import { submitToApi, writeJson } from '../../call-api.server.ts';
import {
  endSignIn,
  isInOwnWindow,
  privateHeaders,
  requirePlatformName,
} from '../../connect/end-sign-in.server.ts';
import { accountsAddress, readSignInProblem } from '../../connect/sign-in-end.ts';
import type { Route } from './+types/callback';

const signInAddress = `/sign-in?redirect_url=${accountsAddress}`;

export async function loader(args: Route.LoaderArgs) {
  const { params, request, url } = args;
  const platform = requirePlatformName(params);
  const { isAuthenticated } = await getAuth(args);
  if (!isAuthenticated) {
    return redirect(signInAddress, { headers: privateHeaders });
  }

  const read = (name: string) => url.searchParams.get(name) ?? undefined;
  const { error, value, ...refusal } = await submitToApi(args, {
    failure: 'The sign-in did not finish',
    path: '/connections/sign-ins/complete',
    schema: completedSignInSchema,
    init: writeJson({
      platform,
      state: read('state') ?? 'missing',
      code: read('code'),
      error: read('error'),
    }),
  });
  const end =
    error === undefined
      ? { platform, ...value }
      : {
          platform,
          outcome: 'failed' as const,
          problem: readSignInProblem(refusal.code),
          returnTo: returnToSchema.safeParse(refusal.returnTo).data,
        };
  return endSignIn(request, end, await isInOwnWindow(request));
}
