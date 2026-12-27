import { billingLinkSchema } from '@swift-wing/shared';
import { redirect } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { loadOrLeave } from '../../settings/load-or-leave.server.ts';
import { goToStripe } from '../../settings/stripe-address.server.ts';
import type { Route } from './+types/invoice-file';

export async function loader(args: Route.LoaderArgs) {
  const path = `/billing/invoices/${encodeURIComponent(args.params.paymentId)}/file`;
  const { url } = await loadOrLeave('/settings/plan?done=invoice-failed', () =>
    loadFromApi(args, { path, schema: billingLinkSchema }),
  );
  return goToStripe(url);
}

export function action() {
  return redirect('/settings/plan');
}
