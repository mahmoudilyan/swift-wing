import { setTimeout as wait } from 'node:timers/promises';
import type Stripe from 'stripe';
import { BillingError } from './billing-error.ts';
import type { SyncContext } from './billing-context.ts';
import { describeFailure } from './log.ts';
import type { Plan } from './plans.ts';

export type CatalogPlan = Plan & { monthlyPrice: number; creditPrice: number };

export type Catalog = {
  currency: string;
  plans: CatalogPlan[];
  creditPriceWithoutPlan: { priceId: string; amount: number } | null;
};

export type ReadCatalog = {
  load: () => Promise<Catalog>;
  peek: () => Promise<Catalog | undefined>;
};

const freshMs = 10 * 60_000;
const failedMs = 15_000;
const peekMs = 2000;

function readAmount(price: Stripe.Price) {
  if (price.unit_amount === null || price.unit_amount <= 0) {
    throw new Error('the price is not a whole amount above 0');
  }
  return price.unit_amount;
}

function checkActive({ active }: Stripe.Price, isRetired: boolean) {
  if (!active && !isRetired) {
    throw new Error('the price is archived in Stripe');
  }
}

function readMonthlyPrice(price: Stripe.Price, isRetired: boolean) {
  checkActive(price, isRetired);
  const { billing_scheme: scheme, recurring } = price;
  const isMonthly = recurring?.interval === 'month' && recurring.interval_count === 1;
  if (!isMonthly || recurring.usage_type !== 'licensed' || scheme !== 'per_unit') {
    throw new Error('the price is not one licensed amount for each month');
  }
  return readAmount(price);
}

function readCreditPrice(price: Stripe.Price, isRetired: boolean) {
  checkActive(price, isRetired);
  if (price.recurring !== null || price.billing_scheme !== 'per_unit') {
    throw new Error('the price for 1,000 credits is not a one-time amount');
  }
  return readAmount(price);
}

function checkOrder(plans: readonly CatalogPlan[]) {
  const offered = plans.filter(({ retired }) => !retired);
  for (const [index, { key, monthlyPrice }] of offered.entries()) {
    if (index > 0 && monthlyPrice <= (offered[index - 1]?.monthlyPrice ?? 0)) {
      throw new Error(`${key}: the plan does not cost more than the one before it`);
    }
  }
}

async function readPlan(stripe: Stripe, plan: Plan) {
  try {
    const [monthly, credits] = await Promise.all([
      stripe.prices.retrieve(plan.priceId),
      stripe.prices.retrieve(plan.creditPriceId),
    ]);
    return {
      plan: {
        ...plan,
        monthlyPrice: readMonthlyPrice(monthly, plan.retired),
        creditPrice: readCreditPrice(credits, plan.retired),
      },
      currencies: [monthly.currency, credits.currency],
    };
  } catch (error) {
    throw new Error(`${plan.key}: ${describeFailure(error)}`, { cause: error });
  }
}

async function readPriceWithoutPlan(stripe: Stripe, priceId: string | null) {
  if (priceId === null) {
    return undefined;
  }
  try {
    const price = await stripe.prices.retrieve(priceId);
    return { currency: price.currency, price: { priceId, amount: readCreditPrice(price, false) } };
  } catch (error) {
    throw new Error(`creditPriceWithoutPlanId: ${describeFailure(error)}`, { cause: error });
  }
}

async function readCatalog({ plans, stripe }: Pick<SyncContext, 'plans' | 'stripe'>) {
  const [read, withoutPlan] = await Promise.all([
    Promise.all(plans.plans.map((plan) => readPlan(stripe, plan))),
    readPriceWithoutPlan(stripe, plans.creditPriceWithoutPlanId),
  ]);
  const currencies = new Set(read.flatMap((plan) => plan.currencies));
  if (withoutPlan !== undefined) {
    currencies.add(withoutPlan.currency);
  }
  const [currency] = currencies;
  if (currency === undefined || currencies.size > 1) {
    throw new Error(`the prices have more than one currency: ${[...currencies].join(', ')}`);
  }
  const catalog: Catalog = {
    currency,
    plans: read.map(({ plan }) => plan),
    creditPriceWithoutPlan: withoutPlan?.price ?? null,
  };
  checkOrder(catalog.plans);
  return catalog;
}

export function createCatalog(
  context: Pick<SyncContext, 'log' | 'plans' | 'stripe'>,
  clock: () => number = Date.now,
): ReadCatalog {
  let known: { catalog: Catalog; readAt: number } | undefined;
  let failedAt = Number.NEGATIVE_INFINITY;
  let reading: Promise<Catalog> | undefined;

  async function read() {
    try {
      const catalog = await readCatalog(context);
      known = { catalog, readAt: clock() };
      return catalog;
    } catch (error) {
      failedAt = clock();
      context.log('error', 'The plans and prices could not be read from Stripe', {
        reason: describeFailure(error),
      });
      throw new BillingError('billing_unreachable', error);
    } finally {
      reading = undefined;
    }
  }

  function load() {
    if (known !== undefined && clock() - known.readAt < freshMs) {
      return Promise.resolve(known.catalog);
    }
    reading ??= read();
    return reading;
  }

  async function peek() {
    if (clock() - failedAt < failedMs) {
      return undefined;
    }
    const loading = load().catch(() => undefined);
    return Promise.race([loading, wait(peekMs, known?.catalog, { ref: false })]);
  }

  return { load, peek };
}
