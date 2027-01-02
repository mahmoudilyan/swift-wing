import { estimateInputSchema, estimateSchema } from '@swift-wing/shared';
import { data } from 'react-router';
import { submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import type { Route } from './+types/estimate';

const estimateFailure = 'We could not count these leads. Try again.';

const olderTabs = { findEmails: null };

export async function action(args: Route.ActionArgs) {
  const { data: input } = estimateInputSchema.safeParse(await args.request.json());
  if (input === undefined) {
    throw data(null, { status: 400 });
  }
  const { value } = await submitToApi(args, {
    failure: estimateFailure,
    path: '/audiences/estimate',
    schema: estimateSchema,
    init: writeJson(input),
  });
  return value === undefined ? { error: estimateFailure } : { value: { ...value, ...olderTabs } };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(estimateFailure, () => serverAction());
}
