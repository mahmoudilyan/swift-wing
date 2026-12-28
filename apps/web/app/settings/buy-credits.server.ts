import { randomUUID } from 'node:crypto';
import { creditPurchaseAnswerSchema, creditPurchaseSchema } from '@swift-wing/shared';
import { data, redirect } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { submitToApi, writeJson } from '../call-api.server.ts';
import { paymentFailure } from './payment-failure.ts';
import { goToStripe } from './stripe-address.server.ts';

const settledRefusals = ['billing_unreachable', 'card_declined', 'price_changed'];

export async function buyCredits(args: ActionFunctionArgs) {
  const form = await args.request.formData();
  const purchase = creditPurchaseSchema.safeParse({
    credits: Number(form.get('credits')),
    amount: Number(form.get('amount')),
    requestId: form.get('requestId'),
    useSavedMethod: form.get('useSavedMethod') === 'true',
  });
  if (!purchase.success) {
    throw data(null, { status: 400 });
  }
  const answer = await submitToApi(args, {
    failure: paymentFailure,
    path: '/billing/credits',
    schema: creditPurchaseAnswerSchema,
    init: writeJson(purchase.data),
  });
  if (answer.error !== undefined) {
    const { code, error } = answer;
    const isSettled = code !== undefined && settledRefusals.includes(code);
    return { error, requestId: isSettled ? randomUUID() : purchase.data.requestId };
  }
  const { value } = answer;
  switch (value.status) {
    case 'paid':
      return redirect(`/settings/plan?done=credits-${value.credits}`);
    case 'processing':
      return redirect('/settings/plan?done=processing');
    case 'redirect':
      return goToStripe(value.url);
  }
}
