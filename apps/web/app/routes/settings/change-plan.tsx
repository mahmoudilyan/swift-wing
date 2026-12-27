import { planPreviewSchema } from '@swift-wing/shared';
import { Button, Dialog, FactList, FactRow } from '@swift-wing/ui';
import { useId } from 'react';
import { Form, Link, useNavigate, useNavigation } from 'react-router';
import { loadFromApi } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { useBilling } from '../../settings/billing-outlet.tsx';
import { changePlan } from '../../settings/change-plan.server.ts';
import { describePlanChange } from '../../settings/describe-plan-change.ts';
import { DialogError } from '../../settings/dialog-error.tsx';
import { loadOrLeave } from '../../settings/load-or-leave.server.ts';
import { paymentFailure } from '../../settings/payment-failure.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/change-plan';

export const handle: PageHandle = { isOverlay: true };

export function meta() {
  return [{ title: 'Change plan | Swiftwing' }];
}

export function loader(args: Route.LoaderArgs) {
  const path = `/billing/plans/${encodeURIComponent(args.params.planKey)}/preview`;
  return loadOrLeave('/settings/plan', () =>
    loadFromApi(args, { path, schema: planPreviewSchema }),
  );
}

export function action(args: Route.ActionArgs) {
  return changePlan(args, args.params.planKey);
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(paymentFailure, () => serverAction());
}

export default function ChangePlan({
  actionData,
  loaderData: preview,
  params: { planKey },
}: Route.ComponentProps) {
  const billing = useBilling();
  const formId = useId();
  const navigate = useNavigate();
  const isBusy = useNavigation().state !== 'idle';
  const planName = billing.plans.find(({ key }) => key === planKey)?.name ?? 'this plan';
  const words = describePlanChange(planName, preview, billing);
  return (
    <Dialog
      isOpen
      width={480}
      title={words.title}
      note={words.note}
      isBusy={isBusy}
      onClose={() => void navigate('/settings/plan', { preventScrollReset: true })}
      footerNote={words.footerNote}
      actions={
        <>
          <Button component={Link} to="/settings/plan" preventScrollReset disabled={isBusy}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" isBusy={isBusy}>
            {isBusy ? words.busyButton : words.button}
          </Button>
        </>
      }
    >
      <Form id={formId} method="post" aria-busy={isBusy}>
        <input type="hidden" name="amountDue" value={preview.amountDue} />
        {preview.prorationDate !== null && (
          <input type="hidden" name="prorationDate" value={preview.prorationDate} />
        )}
        <FactList>
          {words.facts.map(({ name, value }) => (
            <FactRow key={name} name={name}>
              {value}
            </FactRow>
          ))}
        </FactList>
      </Form>
      <DialogError error={isBusy ? undefined : actionData?.error} />
    </Dialog>
  );
}
