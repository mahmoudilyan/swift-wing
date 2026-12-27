import { findBillingAccount, findCredits, findMonthPlan } from '@swift-wing/database';
import type { BillingAccount, Credits } from '@swift-wing/database';
import type { Billing } from '@swift-wing/shared';
import { monthAfter, monthOf } from '@swift-wing/shared';
import type { SyncContext } from './billing-context.ts';
import type { Catalog, CatalogPlan } from './load-catalog.ts';
import type { Plans } from './plans.ts';
import { isLive } from './read-account.ts';

export type Situation = {
  account: BillingAccount | undefined;
  credits: Credits;
  current: { key: string; name: string } | undefined;
  freeCredits: number | null;
  isPaid: boolean;
  month: string;
  nextKey: string | null;
  renewsOn: string;
};

export type BillingStatus = Billing['status'];

const microsPerCredit = 1000;

function readPlans(
  account: BillingAccount | undefined,
  monthPlan: Situation['current'],
  { plans }: Plans,
): Pick<Situation, 'current' | 'isPaid' | 'nextKey'> {
  if (account === undefined || !isLive(account.subscriptionStatus)) {
    return { current: undefined, isPaid: false, nextKey: null };
  }
  return {
    current: monthPlan ?? plans.find(({ key }) => key === account.planKey),
    isPaid: account.subscriptionStatus === 'active' && monthPlan !== undefined,
    nextKey: account.cancelsAt === null ? account.planKey : null,
  };
}

export async function readSituation(
  { database, now, plans }: Pick<SyncContext, 'database' | 'now' | 'plans'>,
  workspaceId: string,
): Promise<Situation> {
  const month = monthOf(now());
  const [account, credits, monthPlan] = await Promise.all([
    findBillingAccount(database, workspaceId),
    findCredits(database, { workspaceId, month }),
    findMonthPlan(database, { workspaceId, month }),
  ]);
  if (credits === undefined) {
    throw new Error('The workspace does not exist');
  }
  const free = credits.freeMicros;
  return {
    account,
    credits,
    ...readPlans(account, monthPlan, plans),
    freeCredits: free === null ? null : Math.floor(free / microsPerCredit),
    month,
    renewsOn: monthAfter(month),
  };
}

export function findStatus({ account, isPaid }: Situation, isWaiting: boolean): BillingStatus {
  if (isWaiting) {
    return 'needs_confirming';
  }
  if (!isLive(account?.subscriptionStatus ?? null)) {
    return 'none';
  }
  if (account?.subscriptionStatus !== 'active') {
    return 'payment_due';
  }
  return isPaid ? 'active' : 'renewing';
}

export function findCreditPrice(
  { creditPriceWithoutPlan, plans }: Catalog,
  { current }: Pick<Situation, 'current'>,
) {
  const plan = plans.find(({ key }) => key === current?.key);
  return plan === undefined
    ? creditPriceWithoutPlan
    : { priceId: plan.creditPriceId, amount: plan.creditPrice };
}

export function isBigger(
  plan: Pick<CatalogPlan, 'monthlyCredits'>,
  current: Pick<CatalogPlan, 'monthlyCredits'>,
) {
  return plan.monthlyCredits > current.monthlyCredits;
}
