import type { Credits } from '@swift-wing/database';
import { creditStepMicros, roundCreditsDown, toCredits, toMicros } from '@swift-wing/shared';

function toStep(micros: number) {
  return Math.round(micros / creditStepMicros) * creditStepMicros;
}

export function describeUsage(credits: Credits) {
  const { allowanceMicros, boughtMicros, monthlyMicros, spentMicros } = credits;
  const { left, used } = toCredits(credits);
  const usedMicros = toMicros(used);
  const boughtUsed = Math.max(0, spentMicros - (monthlyMicros ?? spentMicros));
  const bought = Math.max(0, roundCreditsDown(boughtMicros - boughtUsed));
  const part = (micros: number, takenMicros: number) =>
    Math.min(usedMicros - takenMicros, toStep(micros));
  const search = part(credits.searchSpentMicros, 0);
  const companies = part(credits.companySpentMicros, search);
  const signals = part(credits.signalSpentMicros, search + companies);
  return {
    total: allowanceMicros === null ? null : roundCreditsDown(allowanceMicros),
    left,
    used,
    lookups: roundCreditsDown(usedMicros - search - companies - signals),
    search: roundCreditsDown(search),
    companies: roundCreditsDown(companies),
    signals: roundCreditsDown(signals),
    boughtLeft: Math.min(left ?? 0, bought),
  };
}
