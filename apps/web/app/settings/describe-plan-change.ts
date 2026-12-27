import type { Billing, PlanPreview } from '@swift-wing/shared';
import { formatNumber } from '../format-count.ts';
import { formatDay } from '../format-day.ts';
import { describePaymentMethod } from './describe-payment-method.ts';
import { priceIn } from './describe-plans.ts';

type Fact = { name: string; value: string };

type PlanChangeWords = {
  title: string;
  note: string;
  facts: Fact[];
  footerNote: string | undefined;
  button: string;
  busyButton: string;
};

function findDayBefore(day: string) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() - 1);
  return formatDay(date.toISOString());
}

export function describePlanChange(
  planName: string,
  { amountDue, creditsAdded, kind, monthlyCredits, monthlyPrice, startsOn }: PlanPreview,
  billing: Billing,
): PlanChangeWords {
  const price = priceIn(billing);
  const { current, paymentMethod } = billing;
  const lastDay = findDayBefore(startsOn);
  const later = [
    { name: `From ${formatDay(startsOn)}`, value: `${price(monthlyPrice)} a month` },
    { name: 'Credits a month', value: formatNumber(monthlyCredits) },
  ];
  const title = `${kind === 'start' ? 'Choose' : 'Change to'} ${planName}`;
  if (kind === 'smaller') {
    return {
      title,
      note: `You keep ${current?.name ?? 'your plan'} until ${lastDay}`,
      facts: later,
      footerNote: undefined,
      button: title,
      busyButton: 'Changing plan',
    };
  }
  const facts = [
    { name: `Until ${lastDay}`, value: price(amountDue) },
    { name: 'Credits added now', value: formatNumber(creditsAdded) },
    ...later,
  ];
  return kind === 'bigger' && paymentMethod !== null
    ? {
        title,
        note: 'Starts today',
        facts,
        footerNote: describePaymentMethod(paymentMethod),
        button: `Pay ${price(amountDue)}`,
        busyButton: 'Paying',
      }
    : {
        title,
        note: 'Starts today',
        facts,
        footerNote: "You pay on Stripe's page",
        button: 'Continue to payment',
        busyButton: 'Continue to payment',
      };
}
