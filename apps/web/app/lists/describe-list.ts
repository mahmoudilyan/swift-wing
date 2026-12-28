import type { ListActivity, ListPage, ListUses } from '@swift-wing/shared';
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

export function describeActivity(
  activity: ListActivity,
  source?: ListEntry['source'],
): {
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
      const { status, words: usual } = goingOn[activity.state];
      const isCompanies = activity.state === 'adding' && source === 'technology';
      const words = isCompanies ? 'Adding companies,' : usual;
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

const shownNames = 3;

function nameSome(names: readonly string[]) {
  const shown = names.slice(0, shownNames);
  const parts =
    names.length > shownNames
      ? [...shown, `${formatNumber(names.length - shownNames)} more`]
      : shown;
  const last = parts.at(-1) ?? '';
  return parts.length < 2 ? last : `${parts.slice(0, -1).join(', ')} and ${last}`;
}

export function describeListUses({ audiences, workflows }: ListUses) {
  const [audience] = audiences;
  const [workflow] = workflows;
  return [
    ...(audience === undefined
      ? []
      : [
          audiences.length === 1
            ? `The audience ${audience} stops updating. People already in it stay there.`
            : `${formatNumber(audiences.length)} audiences stop updating: ${nameSome(audiences)}. People already in them stay there.`,
        ]),
    ...(workflow === undefined
      ? []
      : [
          workflows.length === 1
            ? `The workflow ${workflow} uses this list and needs another one.`
            : `${formatNumber(workflows.length)} workflows use this list and need another one: ${nameSome(workflows)}.`,
        ]),
  ];
}
