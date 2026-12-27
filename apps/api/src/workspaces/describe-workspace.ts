import { usageMonth } from '@swift-wing/database';
import type { findWorkspaceSummary } from '@swift-wing/database';
import { toCredits } from '@swift-wing/shared';
import type { WorkspaceSummary } from '@swift-wing/shared';

type StoredSummary = NonNullable<Awaited<ReturnType<typeof findWorkspaceSummary>>>;

function describeWorkspaceWithoutBilling() {
  return { plan: null, canBuyCredits: false };
}

function findRenewalDate(at: Date) {
  return usageMonth(new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1)));
}

export function describeWorkspace(
  id: string,
  { name, hasActiveRun, spentMicros, allowanceMicros, monthlyMicros }: StoredSummary,
  at: Date,
): WorkspaceSummary {
  const { plan, canBuyCredits } = describeWorkspaceWithoutBilling();
  const { used, left } = toCredits({ spentMicros, allowanceMicros });
  const { left: monthly } = toCredits({ spentMicros: 0, allowanceMicros: monthlyMicros });
  const { left: total } = toCredits({ spentMicros: 0, allowanceMicros });
  return {
    id,
    name,
    plan,
    credits: {
      monthly,
      total,
      left,
      used,
      renewsOn: findRenewalDate(at),
    },
    hasActiveRun,
    canBuyCredits,
    accountProblem: null,
  };
}
