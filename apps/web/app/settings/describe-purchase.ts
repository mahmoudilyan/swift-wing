import type { Billing } from '@swift-wing/shared';
import { describePaymentMethod } from './describe-payment-method.ts';
import { priceIn } from './describe-plans.ts';

type Pack = Billing['packs'][number];

export function describePurchase(billing: Billing, pack: Pack) {
  const { credits, current, isTaxExtra, packs, paymentMethod } = billing;
  const price = priceIn(billing);
  const perThousand = `${price((pack.price * 1000) / pack.credits)} for 1,000`;
  const words = {
    note: current === null ? perThousand : `${perThousand} on the ${current.name} plan`,
    options: packs.map((option) => ({ ...option, end: price(option.price) })),
    leftNow: credits.left ?? 0,
    leftAfter: (credits.left ?? 0) + pack.credits,
  };
  return paymentMethod === null || isTaxExtra
    ? {
        ...words,
        paysHere: false,
        footerNote: "You pay on Stripe's page",
        button: 'Continue to payment',
        busyButton: 'Continue to payment',
      }
    : {
        ...words,
        paysHere: true,
        footerNote: describePaymentMethod(paymentMethod),
        button: `Pay ${price(pack.price)}`,
        busyButton: 'Paying',
      };
}
