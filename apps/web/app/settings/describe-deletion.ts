import type { DeletionPreview } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../format-count.ts';
import { formatDay } from '../format-day.ts';

export function describeDeletion(preview: DeletionPreview) {
  const { audienceCount, boughtLeft, listCount, name, planEndsOn, planName, workflowCount } =
    preview;
  const lists = formatCount(listCount, 'list');
  const workflows = formatCount(workflowCount, 'workflow');
  const audiences = formatCount(audienceCount, 'audience');
  const isOne = boughtLeft === 1;
  return {
    title: `Delete ${name}?`,
    note: `${lists}, ${workflows} and ${audiences} go with it.`,
    warnings: [
      `Runs stop now and workflows are turned off. You can restore the workspace until ${formatDay(preview.restorableUntil)}. After that it is gone for good.`,
      planName === null || planEndsOn === null
        ? null
        : `${planName} ends on ${formatDay(planEndsOn)} and is not charged again.`,
      boughtLeft === 0
        ? null
        : `${formatNumber(boughtLeft)} bought ${isOne ? 'credit is' : 'credits are'} lost after that date and ${isOne ? 'is' : 'are'} not refunded.`,
      audienceCount === 0
        ? null
        : 'Its audiences stay on the ad platforms until that date. Then Swiftwing deletes them there.',
    ].filter((warning) => warning !== null),
  };
}
