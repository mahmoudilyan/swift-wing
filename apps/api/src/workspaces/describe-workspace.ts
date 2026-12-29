import type { findWorkspaceSummary } from '@swift-wing/database';
import { monthAfter, monthOf, toCredits } from '@swift-wing/shared';
import type { BuyingBlock, WorkspaceSummary } from '@swift-wing/shared';

type StoredSummary = NonNullable<Awaited<ReturnType<typeof findWorkspaceSummary>>>;

export type WorkspaceBilling = {
  planName: string | null;
  nextMicros: number | null;
  buyingBlock: BuyingBlock | null;
};

export function describeWorkspace(
  id: string,
  {
    accountProblem,
    isAdmin,
    name,
    hasActiveRun,
    spentMicros,
    allowanceMicros,
    monthlyMicros,
  }: StoredSummary & { accountProblem: string | null; isAdmin: boolean },
  { planName, nextMicros, buyingBlock }: WorkspaceBilling,
  at: Date,
): WorkspaceSummary {
  const { used, left } = toCredits({ spentMicros, allowanceMicros });
  const { left: monthly } = toCredits({ spentMicros: 0, allowanceMicros: monthlyMicros });
  const { left: next } = toCredits({ spentMicros: 0, allowanceMicros: nextMicros });
  const { left: total } = toCredits({ spentMicros: 0, allowanceMicros });
  return {
    id,
    name,
    plan: planName === null ? null : { name: planName },
    credits: {
      monthly,
      total,
      left,
      used,
      next,
      renewsOn: monthAfter(monthOf(at)),
    },
    isAdmin,
    hasActiveRun,
    canBuyCredits: buyingBlock === null,
    buyingBlock,
    accountProblem,
  };
}
