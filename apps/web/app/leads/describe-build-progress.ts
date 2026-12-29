import type { ListBuild } from '@swift-wing/shared';
import { describeMoment } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';

export type BuildProgress = { title: string; text: string; tone: 'capped' | 'running' };

export function describeProgress(
  { addedCount, companies, requestedCount }: ListBuild,
  moments: Moments,
): BuildProgress | null {
  if (companies === null) {
    return null;
  }
  const { waiting } = companies;
  if (waiting === null) {
    return {
      title: 'Each website is checked before it is added',
      text: 'You pay only for the companies that are added. You can leave this page.',
      tone: 'running',
    };
  }
  const isDue = Date.parse(waiting.until) <= moments.now.getTime();
  const goesOn = isDue
    ? 'in a moment'
    : `by itself. Next try: ${describeMoment(waiting.until, moments)}`;
  return {
    title: `Waiting for ${waiting.platform ?? 'a website host'}`,
    text: `${waiting.platform ?? 'It'} asked us to slow down. ${formatNumber(addedCount)} of ${formatNumber(requestedCount)} companies were added. The search goes on ${goesOn}. Waiting costs nothing.`,
    tone: 'capped',
  };
}
