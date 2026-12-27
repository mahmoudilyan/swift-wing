import type { ListActivity, ListPage } from '@swift-wing/shared';
import type { BadgeStatus } from '@swift-wing/ui';
import { formatCount, formatNumber } from '../format-count.ts';
import { listFilterLabels } from './list-view.ts';

export type ListEntry = ListPage['lists'][number];

const activityPause = 5000;

const goingOn = {
  adding: { status: 'running', words: 'Adding people,' },
  running: { status: 'running', words: 'Running,' },
  paused: { status: 'paused', words: 'Paused,' },
  ended: { status: 'ended', words: 'Ended,' },
  stopped: { status: 'failed', words: 'Stopped at' },
} as const satisfies Record<string, { status: BadgeStatus; words: string }>;

const settled = {
  finished: { status: 'done', words: 'Finished' },
  not_run: { status: 'none', words: 'Not run' },
} as const satisfies Record<string, { status: BadgeStatus; words: string }>;

export function describeActivity(activity: ListActivity): {
  status: BadgeStatus;
  words: string;
} | null {
  switch (activity.state) {
    case 'none':
      return null;
    case 'finished':
    case 'not_run':
      return settled[activity.state];
    default: {
      const { status, words } = goingOn[activity.state];
      const progress = `${formatNumber(activity.done)} of ${formatNumber(activity.total)}`;
      return { status, words: `${words} ${progress}` };
    }
  }
}

export function describeSource({ source, isLive }: Pick<ListEntry, 'isLive' | 'source'>) {
  return listFilterLabels.source[isLive ? 'live' : source];
}

export function describeLeads({
  emailCount,
  isLive,
  leadCount,
}: Pick<ListEntry, 'emailCount' | 'isLive' | 'leadCount'>) {
  const leads = formatCount(leadCount, 'lead');
  if (isLive) {
    return `${leads}, live`;
  }
  return emailCount === null ? leads : `${leads}, ${formatCount(emailCount, 'email')} found`;
}

export function findListPause({ lists }: Pick<ListPage, 'lists'>) {
  return lists.some(({ activity }) => activity.state === 'adding' || activity.state === 'running')
    ? activityPause
    : null;
}

export function describeListDeletion({
  isLive,
  leadCount,
}: Pick<ListEntry, 'isLive' | 'leadCount'>) {
  if (isLive) {
    return 'Its leads stay in the lists they came from.';
  }
  const runs = 'Runs that are going will end.';
  if (leadCount === 0) {
    return `It has no leads. ${runs}`;
  }
  return leadCount === 1
    ? `Its 1 lead goes with it, and leaves any live list it is in. ${runs}`
    : `Its ${formatNumber(leadCount)} leads go with it, and leave any live list they are in. ${runs}`;
}
