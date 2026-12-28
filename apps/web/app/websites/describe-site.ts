import type { Site } from '@swift-wing/shared';
import type { CheckState } from '@swift-wing/ui';
import { describeAge, describeLongDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';

const hourMs = 60 * 60_000;
export const silentAfterMs = 48 * hourMs;

type SiteFacts = Pick<Site, 'createdAt' | 'lastVisitAt' | 'recentVisits'>;

function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function describeSilence(lastVisitAt: string, now: Date) {
  const hours = Math.floor((now.getTime() - new Date(lastVisitAt).getTime()) / hourMs);
  return hours < 96 ? `${hours} hours` : `${Math.floor(hours / 24)} days`;
}

export function isSilent({ lastVisitAt }: Pick<Site, 'lastVisitAt'>, now: Date) {
  return lastVisitAt !== null && now.getTime() - new Date(lastVisitAt).getTime() >= silentAfterMs;
}

export function describeSite(
  { createdAt, lastVisitAt, recentVisits }: SiteFacts,
  moments: Moments,
): { state: CheckState; note: string } {
  if (lastVisitAt === null) {
    return {
      state: 'waiting',
      note: `No visit yet. Added on ${describeLongDay(createdAt, moments)}`,
    };
  }
  const count = `${formatNumber(recentVisits)} in 30 days`;
  return isSilent({ lastVisitAt }, moments.now)
    ? {
        state: 'failed',
        note: `No visits for ${describeSilence(lastVisitAt, moments.now)}. ${count}`,
      }
    : {
        state: 'passed',
        note: `Live. Last visit ${lowerFirst(describeAge(lastVisitAt, moments))}, ${count}`,
      };
}
