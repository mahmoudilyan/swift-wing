import { billingLinkSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { submitToApi, writeJson } from '../call-api.server.ts';
import type { BillingIntent } from './billing-intent.ts';
import { paymentFailure } from './payment-failure.ts';
import { goToStripe } from './stripe-address.server.ts';

async function followLink(args: ActionFunctionArgs, path: string, init: RequestInit = {}) {
  const { error, value } = await submitToApi(args, {
    failure: 'We could not reach our payment provider. Try again in a moment.',
    path,
    schema: billingLinkSchema,
    init,
  });
  return error === undefined ? goToStripe(value.url) : { error };
}

async function keepPlan(args: ActionFunctionArgs) {
  const { error } = await submitToApi(args, {
    failure: paymentFailure,
    path: '/billing/plan/keep',
    schema: z.object({ status: z.literal('changed') }),
  });
  return error === undefined ? redirect('/settings/plan?done=kept') : { error };
}

export function answerIntent(args: ActionFunctionArgs, intent: BillingIntent) {
  switch (intent) {
    case 'keep':
      return keepPlan(args);
    case 'open-invoice':
      return followLink(args, '/billing/open-invoice');
    case 'cancel':
    case 'card':
      return followLink(args, '/billing/portal', writeJson({ purpose: intent }));
  }
}
