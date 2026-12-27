import {
  audienceListSchema,
  chooseAccountSchema,
  chosenAccountSchema,
  signInAccountsSchema,
} from '@swift-wing/shared';
import { Suspense } from 'react';
import { Await, redirect, useLocation } from 'react-router';
import type { ActionFunctionArgs, ShouldRevalidateFunctionArgs } from 'react-router';
import { z } from 'zod';
import { loadFromApi, requireToken, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { AccountChooser, FailedChooser, LoadingChooser } from '../../connect/account-chooser.tsx';
import { addToAddress, findParentAddress } from '../../connect/sign-in-end.ts';
import { signInPath } from '../../connect/sign-in-path.server.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/choose-account';

export const handle: PageHandle = { isOverlay: true };

const chooseFailure = 'We could not connect the account. Check your connection and try again.';

export function meta() {
  return [{ title: 'Choose an ad account | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  await requireToken(args);
  const answer = submitToApi(args, {
    failure: 'We could not load the accounts. Try again.',
    method: 'GET',
    path: signInPath(args.params.signInId, 'accounts'),
    schema: signInAccountsSchema,
  });
  return { answer };
}

export function shouldRevalidate({ currentParams, nextParams }: ShouldRevalidateFunctionArgs) {
  return currentParams['signInId'] !== nextParams['signInId'];
}

async function findNextPage(args: ActionFunctionArgs, parent: string) {
  if (parent !== '/ads') {
    return parent;
  }
  const { audiences } = await loadFromApi(args, {
    path: '/audiences',
    schema: audienceListSchema,
  });
  return audiences.length === 0 ? '/ads/new' : parent;
}

export async function action(args: Route.ActionArgs) {
  const { params, request, url } = args;
  const parent = findParentAddress(url);
  const form = await request.formData();
  if (form.get('intent') === 'cancel') {
    await submitToApi(args, {
      failure: 'The sign-in was not given back',
      path: signInPath(params.signInId, 'cancel'),
      schema: z.undefined(),
    });
    return redirect(parent);
  }

  const { data: choice } = chooseAccountSchema.safeParse({ accountId: form.get('accountId') });
  if (choice === undefined) {
    return { error: 'Choose an account.' };
  }
  const { error, value } = await submitToApi(args, {
    failure: chooseFailure,
    path: signInPath(params.signInId, 'account'),
    schema: chosenAccountSchema,
    init: writeJson(choice),
  });
  return error === undefined
    ? redirect(addToAddress(await findNextPage(args, parent), { connected: value.platform }))
    : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(chooseFailure, () => serverAction());
}

export default function ChooseAccount({ actionData, loaderData, params }: Route.ComponentProps) {
  const returnTo = findParentAddress(useLocation());
  return (
    <Suspense key={params.signInId} fallback={<LoadingChooser />}>
      <Await resolve={loaderData.answer}>
        {({ error, value }) =>
          error === undefined ? (
            <AccountChooser
              key={params.signInId}
              offer={value}
              error={actionData?.error}
              returnTo={returnTo}
            />
          ) : (
            <FailedChooser error={error} />
          )
        }
      </Await>
    </Suspense>
  );
}
