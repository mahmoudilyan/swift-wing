import type { ListHead } from '@swift-wing/shared';
import { formatNumber } from '../format-count.ts';

type Build = NonNullable<ListHead['build']>;
type Counts = NonNullable<Build['companies']>;
export type BuildResult = { title: string; text: string; tone: 'failed' | 'plain' };

const shownForMs = 24 * 60 * 60 * 1000;
const list = new Intl.ListFormat('en-GB', { type: 'conjunction' });

function describeLeftOut({
  goneCount,
  knownCount,
  outsideCount,
  unconfirmedCount,
  unfitCount,
}: Counts) {
  const reasons = [
    { count: goneCount, words: goneCount === 1 ? 'that is gone' : 'that are gone' },
    { count: outsideCount, words: 'in another country' },
    { count: knownCount, words: 'you already have or asked to leave out' },
    { count: unfitCount, words: 'without what you asked for' },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, words }) => `${formatNumber(count)} ${words}`);
  return [
    ...(reasons.length === 0 ? [] : [`Left out at no cost: ${list.format(reasons)}.`]),
    ...(unconfirmedCount === 0
      ? []
      : [`${formatNumber(unconfirmedCount)} could not be confirmed.`]),
  ].join(' ');
}

function describeAdded({ addedCount, requestedCount }: Build) {
  const added =
    addedCount < requestedCount
      ? `${formatNumber(addedCount)} of ${formatNumber(requestedCount)}`
      : formatNumber(addedCount);
  return `${added} ${requestedCount === 1 ? 'company was' : 'companies were'} added`;
}

export function describeBuildResult(build: ListHead['build'], now: number): BuildResult | null {
  if (build === null || build.companies === null || build.finishedAt === null) {
    return null;
  }
  if (now - Date.parse(build.finishedAt) > shownForMs) {
    return null;
  }
  const leftOut = describeLeftOut(build.companies);
  switch (build.status) {
    case 'finished':
      return { title: describeAdded(build), text: leftOut, tone: 'plain' };
    case 'failed':
      return {
        title: `The search stopped after ${formatNumber(build.addedCount)} of ${formatNumber(build.requestedCount)} companies`,
        text: `You paid only for the companies that were added. ${leftOut}`.trim(),
        tone: 'failed',
      };
    default:
      return null;
  }
}
