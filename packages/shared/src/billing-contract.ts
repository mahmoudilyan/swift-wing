import { z } from 'zod';
import { creditAmountSchema } from './credits.ts';

export const creditsPerPack = 1000;
export const creditPacks = [1000, 5000, 10_000] as const;

export const creditPackSchema = z.literal(creditPacks);

const count = z.number().int().min(0);

export const billingPlanSchema = z.object({
  key: z.string(),
  name: z.string(),
  monthlyCredits: count,
  monthlyPrice: count,
  creditPrice: count,
  state: z.enum(['current', 'next', 'available', 'covered']),
});

export type BillingPlan = z.output<typeof billingPlanSchema>;

export const paymentMethodSchema = z.object({
  type: z.string(),
  brand: z.string().nullable(),
  lastFour: z.string().nullable(),
});

export type PaymentMethod = z.output<typeof paymentMethodSchema>;

export const billingInvoiceSchema = z.object({
  id: z.uuid(),
  paidAt: z.iso.datetime(),
  kind: z.enum(['plan', 'plan_start', 'plan_change', 'credits']),
  planName: z.string().nullable(),
  previousPlanName: z.string().nullable(),
  month: z.iso.date().nullable(),
  credits: creditAmountSchema,
  amountPaid: count,
  currency: z.string(),
  refunded: z.enum(['none', 'partly', 'fully']),
});

export type BillingInvoice = z.output<typeof billingInvoiceSchema>;

export const billingSchema = z.object({
  setup: z.enum(['ready', 'not_set_up', 'unreachable']),
  isAdmin: z.boolean(),
  canBuyCredits: z.boolean(),
  isTaxExtra: z.boolean(),
  month: z.iso.date(),
  renewsOn: z.iso.date(),
  credits: z.object({
    total: creditAmountSchema.nullable(),
    left: creditAmountSchema.nullable(),
    used: creditAmountSchema,
    lookups: creditAmountSchema,
    search: creditAmountSchema,
    companies: creditAmountSchema,
    signals: creditAmountSchema,
    boughtLeft: creditAmountSchema,
    free: creditAmountSchema.nullable(),
    next: creditAmountSchema.nullable(),
  }),
  currency: z.string().nullable(),
  plans: z.array(billingPlanSchema),
  current: z
    .object({
      key: z.string(),
      name: z.string(),
      endsOn: z.iso.date().nullable(),
      nextPlanName: z.string().nullable(),
    })
    .nullable(),
  status: z.enum(['none', 'active', 'renewing', 'payment_due', 'needs_confirming']),
  packs: z.array(z.object({ credits: creditPackSchema, price: count })),
  paymentMethod: paymentMethodSchema.nullable(),
  invoices: z.array(billingInvoiceSchema),
  hasMoreInvoices: z.boolean(),
  checkout: z
    .object({
      state: z.enum(['paid', 'processing']),
      planName: z.string().nullable(),
      credits: creditAmountSchema.nullable(),
    })
    .nullable(),
});

export type Billing = z.output<typeof billingSchema>;

export const planPreviewSchema = z.object({
  kind: z.enum(['start', 'bigger', 'smaller']),
  amountDue: count,
  creditsAdded: count,
  prorationDate: z.number().int().nullable(),
  monthlyPrice: count,
  monthlyCredits: count,
  startsOn: z.iso.date(),
});

export type PlanPreview = z.output<typeof planPreviewSchema>;

export const planChangeSchema = z.object({
  planKey: z.string(),
  prorationDate: z.number().int().nullable(),
  amountDue: count,
});

export type PlanChange = z.output<typeof planChangeSchema>;

export const planChangeAnswerSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('changed') }),
  z.object({ status: z.literal('processing') }),
  z.object({ status: z.literal('redirect'), url: z.url() }),
]);

export type PlanChangeAnswer = z.output<typeof planChangeAnswerSchema>;

export const creditPurchaseSchema = z.object({
  credits: creditPackSchema,
  amount: count,
  requestId: z.uuid(),
  useSavedMethod: z.boolean(),
});

export type CreditPurchase = z.output<typeof creditPurchaseSchema>;

export const creditPurchaseAnswerSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('paid'), credits: creditPackSchema }),
  z.object({ status: z.literal('processing') }),
  z.object({ status: z.literal('redirect'), url: z.url() }),
]);

export type CreditPurchaseAnswer = z.output<typeof creditPurchaseAnswerSchema>;

export const portalRequestSchema = z.object({ purpose: z.enum(['card', 'cancel']) });

export const billingLinkSchema = z.object({ url: z.url() });

export function isStripeAddress(address: string) {
  const { hostname, protocol } = new URL(address);
  return protocol === 'https:' && (hostname === 'stripe.com' || hostname.endsWith('.stripe.com'));
}
