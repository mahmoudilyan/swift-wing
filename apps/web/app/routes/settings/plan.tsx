import { billingSchema } from '@swift-wing/shared';
import type { Billing } from '@swift-wing/shared';
import { Button } from '@swift-wing/ui';
import { data, Link, replace, useLocation } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { answerIntent } from '../../settings/billing-actions.server.ts';
import { billingIntentSchema } from '../../settings/billing-intent.ts';
import { BillingMessage, BillingProblem } from '../../settings/billing-messages.tsx';
import { BillingOutlet } from '../../settings/billing-outlet.tsx';
import { CreditsPart } from '../../settings/credits-part.tsx';
import { InvoicesPart } from '../../settings/invoices-part.tsx';
import { paymentFailure } from '../../settings/payment-failure.ts';
import { PlanPart } from '../../settings/plan-part.tsx';
import { SettingsPage, SettingsParts } from '../../settings/settings-page.tsx';
import { useDone } from '../../settings/use-done.ts';
import { usePolling } from '../../settings/use-polling.ts';
import type { Route } from './+types/plan';

export function meta() {
  return [{ title: 'Plan and credits | Swiftwing' }];
}

function pickQuery(searchParams: URLSearchParams) {
  const query = new URLSearchParams();
  for (const name of ['checkout', 'invoices']) {
    const value = searchParams.get(name);
    if (value !== null) {
      query.set(name, value);
    }
  }
  return query.toString();
}

function leaveCheckout({ checkout }: Billing) {
  if (checkout?.state === 'paid') {
    const done = checkout.credits === null ? 'plan' : `credits-${checkout.credits}`;
    throw replace(`/settings/plan?done=${done}`);
  }
}

export async function loader(args: Route.LoaderArgs) {
  const billing = await loadFromApi(args, {
    path: `/billing?${pickQuery(args.url.searchParams)}`,
    schema: billingSchema,
  });
  leaveCheckout(billing);
  return billing;
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const intent = billingIntentSchema.safeParse(form.get('intent'));
  if (!intent.success) {
    throw data(null, { status: 400 });
  }
  return answerIntent(args, intent.data);
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(paymentFailure, () => serverAction());
}

export default function Plan({ actionData, loaderData: billing }: Route.ComponentProps) {
  const isCovered = useLocation().pathname !== '/settings/plan';
  const done = useDone(isCovered);
  usePolling(billing.checkout?.state === 'processing');
  return (
    <>
      <SettingsPage
        address="/settings/plan"
        actions={
          billing.canBuyCredits && (
            <Button
              variant="primary"
              icon="plus"
              component={Link}
              to="/settings/plan/buy"
              preventScrollReset
            >
              Buy credits
            </Button>
          )
        }
        message={<BillingMessage billing={billing} done={done} />}
        problem={<BillingProblem billing={billing} error={actionData?.error} />}
      >
        <SettingsParts>
          <CreditsPart billing={billing} />
          <PlanPart billing={billing} />
          <InvoicesPart billing={billing} />
        </SettingsParts>
      </SettingsPage>
      <BillingOutlet billing={billing} />
    </>
  );
}
