import { planChangeAnswerSchema, planChangeSchema } from '@swift-wing/shared';
import { data, redirect } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';
import { submitToApi, writeJson } from '../call-api.server.ts';
import { paymentFailure } from './payment-failure.ts';
import { goToStripe } from './stripe-address.server.ts';

export async function changePlan(args: ActionFunctionArgs, planKey: string) {
  const form = await args.request.formData();
  const prorationDate = form.get('prorationDate');
  const change = planChangeSchema.safeParse({
    planKey,
    amountDue: Number(form.get('amountDue')),
    prorationDate: prorationDate === null ? null : Number(prorationDate),
  });
  if (!change.success) {
    throw data(null, { status: 400 });
  }
  const { error, value } = await submitToApi(args, {
    failure: paymentFailure,
    path: '/billing/plan',
    schema: planChangeAnswerSchema,
    init: writeJson(change.data),
  });
  if (error !== undefined) {
    return { error };
  }
  switch (value.status) {
    case 'changed':
      return redirect('/settings/plan?done=plan');
    case 'processing':
      return redirect('/settings/plan?done=processing');
    case 'redirect':
      return goToStripe(value.url);
  }
}
