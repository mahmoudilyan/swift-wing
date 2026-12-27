import type { Billing, BillingInvoice, PaymentMethod, PlanPreview } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { billingExample } from '../../tests/billing-example.ts';
import { describeDone, describePaymentProblem, readDone } from './describe-billing-notice.ts';
import type { Done } from './describe-billing-notice.ts';
import { describeInvoice } from './describe-invoice.ts';
import { describePaidWith, describePaymentMethod } from './describe-payment-method.ts';
import { describePlanChange } from './describe-plan-change.ts';
import { describePurchase } from './describe-purchase.ts';

const invoice: BillingInvoice = {
  id: '0193b4c0-0000-7000-8000-000000000001',
  paidAt: '2026-11-18T09:00:00.000Z',
  kind: 'plan_change',
  planName: 'Large',
  previousPlanName: 'Middle',
  month: '2026-11-01',
  credits: 11_612,
  amountPaid: 9677,
  currency: 'usd',
  refunded: 'none',
};

test.each<[Partial<BillingInvoice>, string]>([
  [{}, 'Middle to Large, November'],
  [{ kind: 'plan_start' }, 'Large, November'],
  [{ kind: 'credits', month: null, credits: 2000 }, '2,000 more credits'],
  [{ kind: 'plan', refunded: 'fully' }, 'Large, November, refunded'],
  [
    { kind: 'credits', month: null, credits: 1000, refunded: 'partly' },
    '1,000 more credits, partly refunded',
  ],
])('an invoice with %j is for "%s"', (change, use) => {
  expect(describeInvoice({ ...invoice, ...change })).toEqual({
    id: invoice.id,
    address: `/settings/plan/invoices/${invoice.id}`,
    date: '18 Nov 2026',
    paid: '$96.77',
    use,
  });
});

test.each<[PaymentMethod, string, string]>([
  [
    { type: 'card', brand: 'visa', lastFour: '4417' },
    'Visa ending in 4417',
    'Paid with the Visa card ending in 4417.',
  ],
  [
    { type: 'card', brand: 'amex', lastFour: '0005' },
    'American Express ending in 0005',
    'Paid with the American Express card ending in 0005.',
  ],
  [
    { type: 'card', brand: 'unknown', lastFour: '0005' },
    'Card ending in 0005',
    'Paid with the card ending in 0005.',
  ],
  [{ type: 'link', brand: null, lastFour: null }, 'Link', 'Paid with Link.'],
])('names the payment method %j', (method, name, sentence) => {
  expect(describePaymentMethod(method)).toBe(name);
  expect(describePaidWith(method)).toBe(sentence);
});

test('reads only the notices it knows from the address', () => {
  expect(readDone(new URLSearchParams('done=credits-5000'))).toBe('credits-5000');
  expect(readDone(new URLSearchParams('done=<b>free</b>'))).toBeNull();
  expect(readDone(new URLSearchParams())).toBeNull();
});

const current = { key: 'middle', name: 'Middle', endsOn: null, nextPlanName: null };

test.each<[Done, Billing['current'], string]>([
  ['credits-5000', current, '5,000 credits added'],
  ['plan', current, 'You are on Middle'],
  ['plan', { ...current, nextPlanName: 'Small' }, 'Small starts on 1 January'],
  ['kept', current, 'You keep Middle'],
  ['processing', current, 'Your payment is on its way'],
  ['invoice-failed', null, 'We could not open this invoice'],
])('after %s with %j it says "%s"', (done, plan, title) => {
  expect(describeDone(done, { ...billingExample, current: plan }).title).toBe(title);
});

test('explains payments that did not go through yet', () => {
  expect(describePaymentProblem(billingExample)).toBeNull();
  expect(describePaymentProblem({ ...billingExample, status: 'payment_due' })).toMatchObject({
    text: "Middle's December credits arrive once it does.",
    action: 'Fix payment',
  });
  expect(describePaymentProblem({ ...billingExample, status: 'needs_confirming' })).toMatchObject({
    action: 'Confirm payment',
  });
  const checkout = { state: 'processing', planName: null, credits: null } as const;
  expect(describePaymentProblem({ ...billingExample, checkout })).toEqual({
    title: 'Your payment is on its way',
    text: 'The credits arrive when it clears.',
  });
});

const [, pack] = billingExample.packs;
if (pack === undefined) {
  throw new Error('The example sells no credits');
}

test('a saved card pays in the dialog', () => {
  expect(describePurchase(billingExample, pack)).toMatchObject({
    note: '$18.50 for 1,000 on the Middle plan',
    paysHere: true,
    footerNote: 'Visa ending in 4417',
    button: 'Pay $92.50',
    leftNow: 4347,
    leftAfter: 9347,
  });
});

test.each<[string, Partial<Billing>]>([
  ['without a saved card', { paymentMethod: null }],
  ['with tax on top', { isTaxExtra: true }],
])('%s the payment happens on the page of Stripe', (_, change) => {
  expect(describePurchase({ ...billingExample, ...change }, pack)).toMatchObject({
    paysHere: false,
    footerNote: "You pay on Stripe's page",
    button: 'Continue to payment',
  });
});

const preview: PlanPreview = {
  kind: 'bigger',
  amountDue: 9677,
  creditsAdded: 11_612,
  prorationDate: 1_797_724_800,
  monthlyPrice: 39_900,
  monthlyCredits: 40_000,
  startsOn: '2027-01-01',
};

test('a bigger plan says what is paid now and later', () => {
  expect(describePlanChange('Large', preview, billingExample)).toMatchObject({
    title: 'Change to Large',
    note: 'Starts today',
    facts: [
      { name: 'Until 31 December', value: '$96.77' },
      { name: 'Credits added now', value: '11,612' },
      { name: 'From 1 January', value: '$399 a month' },
      { name: 'Credits a month', value: '40,000' },
    ],
    footerNote: 'Visa ending in 4417',
    button: 'Pay $96.77',
  });
});

test('a smaller plan starts next month and charges nothing now', () => {
  expect(
    describePlanChange('Small', { ...preview, kind: 'smaller', amountDue: 0 }, billingExample),
  ).toMatchObject({
    note: 'You keep Middle until 31 December',
    facts: [{ name: 'From 1 January' }, { name: 'Credits a month' }],
    footerNote: undefined,
    button: 'Change to Small',
  });
});

test('a first plan is paid on the page of Stripe, even with a saved card', () => {
  expect(
    describePlanChange(
      'Large',
      { ...preview, kind: 'start' },
      { ...billingExample, current: null },
    ),
  ).toMatchObject({ title: 'Choose Large', button: 'Continue to payment' });
});
