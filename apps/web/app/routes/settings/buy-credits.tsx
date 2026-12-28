import { workspaceSummarySchema } from '@swift-wing/shared';
import type { Billing } from '@swift-wing/shared';
import { Button, Dialog, FactList, FactRow, OptionList } from '@swift-wing/ui';
import { useId, useState } from 'react';
import { data, Form, Link, redirect, useNavigate, useNavigation, useSubmit } from 'react-router';
import { z } from 'zod';
import { loadFromApi } from '../../call-api.server.ts';
import { TextButton } from '../../components/text-action.tsx';
import { useBilling } from '../../settings/billing-outlet.tsx';
import { buyCredits } from '../../settings/buy-credits.server.ts';
import { describeCreditCount } from '../../settings/describe-credits-part.ts';
import { describePurchase } from '../../settings/describe-purchase.ts';
import { DialogError } from '../../settings/dialog-error.tsx';
import classes from '../../settings/dialog-parts.module.css';
import { paymentFailure } from '../../settings/payment-failure.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/buy-credits';

export const handle: PageHandle = { isOverlay: true };

const requestIdSchema = z.uuid();

export function meta() {
  return [{ title: 'Buy credits | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { canBuyCredits } = await loadFromApi(args, {
    path: '/workspace',
    schema: workspaceSummarySchema,
  });
  if (!canBuyCredits) {
    throw redirect('/settings/plan');
  }
  return { requestId: crypto.randomUUID() };
}

export function action(args: Route.ActionArgs) {
  return buyCredits(args);
}

export async function clientAction({ request, serverAction }: Route.ClientActionArgs) {
  const form = await request.clone().formData();
  try {
    return await serverAction();
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }
    return data(
      { error: paymentFailure, requestId: requestIdSchema.parse(form.get('requestId')) },
      { status: 503 },
    );
  }
}

type PurchaseDialogProps = { billing: Billing; error: string | undefined; requestId: string };

function PurchaseDialog({ billing, error, requestId }: PurchaseDialogProps) {
  const [chosen, setChosen] = useState('5000');
  const formId = useId();
  const navigate = useNavigate();
  const submit = useSubmit();
  const isPaying = useNavigation().state !== 'idle';
  const pack = billing.packs.find(({ credits }) => String(credits) === chosen);
  if (pack === undefined) {
    return null;
  }

  const words = describePurchase(billing, pack);
  const amount = String(pack.price);
  return (
    <Dialog
      isOpen
      width={480}
      title="Buy credits"
      note={words.note}
      isBusy={isPaying}
      onClose={() => void navigate('/settings/plan', { preventScrollReset: true })}
      footerNote={words.footerNote}
      actions={
        <>
          <Button component={Link} to="/settings/plan" preventScrollReset disabled={isPaying}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" isBusy={isPaying}>
            {isPaying ? words.busyButton : words.button}
          </Button>
        </>
      }
    >
      <Form id={formId} method="post" className={classes['form']} aria-busy={isPaying}>
        <input type="hidden" name="amount" value={amount} />
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="useSavedMethod" value={String(words.paysHere)} />
        <OptionList
          label="Credits"
          name="credits"
          value={chosen}
          onChange={setChosen}
          options={words.options.map(({ credits, end }) => ({
            value: String(credits),
            name: describeCreditCount(credits),
            end,
            isEndLarge: true,
          }))}
        />
        {words.paysHere && (
          <div>
            <TextButton
              isDisabled={isPaying}
              onClick={() =>
                void submit(
                  { amount, credits: chosen, requestId, useSavedMethod: 'false' },
                  { method: 'post' },
                )
              }
            >
              Use another card
            </TextButton>
          </div>
        )}
      </Form>
      <div className={classes['facts']}>
        <FactList>
          <FactRow name="Left now">{describeCreditCount(words.leftNow)}</FactRow>
          <FactRow name="Left after paying" isTotal>
            {describeCreditCount(words.leftAfter)}
          </FactRow>
        </FactList>
      </div>
      <DialogError error={isPaying ? undefined : error} />
    </Dialog>
  );
}

export default function BuyCredits({ actionData, loaderData }: Route.ComponentProps) {
  return (
    <PurchaseDialog
      billing={useBilling()}
      error={actionData?.error}
      requestId={actionData?.requestId ?? loaderData.requestId}
    />
  );
}
