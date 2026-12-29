import type { Credits } from '@swift-wing/database';
import { microsPerCredit } from '@swift-wing/shared';

export function describeUsage(credits: Credits) {
  const { allowanceMicros, boughtMicros, monthlyMicros, spentMicros } = credits;
  const used = Math.ceil(spentMicros / microsPerCredit);
  const total = allowanceMicros === null ? null : Math.floor(allowanceMicros / microsPerCredit);
  const left = total === null ? null : Math.max(0, total - used);
  const boughtUsed = Math.max(0, spentMicros - (monthlyMicros ?? spentMicros));
  const bought = Math.max(0, Math.floor((boughtMicros - boughtUsed) / microsPerCredit));
  const part = (micros: number, taken: number) =>
    Math.min(used - taken, Math.round(micros / microsPerCredit));
  const search = part(credits.searchSpentMicros, 0);
  const companies = part(credits.companySpentMicros, search);
  const signals = part(credits.signalSpentMicros, search + companies);
  return {
    total,
    left,
    used,
    lookups: used - search - companies - signals,
    search,
    companies,
    signals,
    boughtLeft: Math.min(left ?? 0, bought),
  };
}
