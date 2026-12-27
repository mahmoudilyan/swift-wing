const refusals = {
  billing_not_set_up: [503, 'Plans and payments are not set up on this server.'],
  billing_unreachable: [503, 'We could not reach our payment provider. You were not charged.'],
  cannot_buy: [409, 'Credits cannot be bought here.'],
  card_declined: [402, 'Your card was declined. Use another card.'],
  no_invoice: [404, 'This invoice does not exist.'],
  no_plan: [404, 'This plan does not exist.'],
  nothing_open: [409, 'There is nothing left to pay.'],
  nothing_to_cancel: [409, 'This workspace has no plan.'],
  payment_due: [409, 'Pay the open invoice first.'],
  payment_uncertain: [
    503,
    'We are not sure the payment went through. Check your invoices before you try again.',
  ],
  plan_covered: [409, 'You already get as many credits without paying.'],
  plan_unchanged: [409, 'You are on this plan already.'],
  price_changed: [409, 'The price changed. Check it and pay again.'],
} as const satisfies Record<string, readonly [number, string]>;

export type BillingRefusal = keyof typeof refusals;

export class BillingError extends Error {
  readonly code: BillingRefusal;
  readonly statusCode: number;

  constructor(code: BillingRefusal, cause?: unknown) {
    const [statusCode, message] = refusals[code];
    super(message, { cause });
    this.name = 'BillingError';
    this.code = code;
    this.statusCode = statusCode;
  }
}
