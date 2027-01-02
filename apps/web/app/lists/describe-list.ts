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

type UseWords = { one: (name: string) => string; more: (count: string, names: string) => string };

function describeUse(names: readonly string[], { one, more }: UseWords) {
  const [name] = names;
  if (name === undefined) {
    return [];
  }
  return [names.length === 1 ? one(name) : more(formatNumber(names.length), nameSome(names))];
}

export function describeListUses({ audiences, signals, signalsLeavingOut, workflows }: ListUses) {
  return [
    ...describeUse(audiences, {
      one: (name) =>
        `The audience ${name} stops updating. It adds nobody, and still takes out people who may not be sent any more. After 30 days, everybody from this list is taken out of it.`,
      more: (count, names) =>
        `${count} audiences stop updating: ${names}. They add nobody, and still take out people who may not be sent any more. After 30 days, everybody from this list is taken out of these ${count} audiences.`,
    }),
    ...describeUse(workflows, {
      one: (name) => `The workflow ${name} uses this list and needs another one.`,
      more: (count, names) => `${count} workflows use this list and need another one: ${names}.`,
    }),
    ...describeUse(signals, {
      one: (name) => `The signal ${name} uses this list and needs another one.`,
      more: (count, names) => `${count} signals use this list and need another one: ${names}.`,
    }),
    ...describeUse(signalsLeavingOut, {
      one: (name) => `The signal ${name} no longer leaves out the companies in this list.`,
      more: (count, names) =>
        `${count} signals no longer leave out the companies in this list: ${names}.`,
    }),
  ];
}
