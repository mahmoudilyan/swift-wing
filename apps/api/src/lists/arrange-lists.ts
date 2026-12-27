import type { ListSummary } from '@swift-wing/database';
import { foldText, listPageSize, listSources } from '@swift-wing/shared';
import type { ListActivity, ListPage, ListQuery } from '@swift-wing/shared';

type Progress = { done: number; total: number };
type Order = (left: ListSummary, right: ListSummary) => number;
type SortKey = NonNullable<ListQuery['sort']>;

const shownStates = {
  adding: 'running',
  running: 'running',
  paused: 'paused',
  ended: 'ended',
  finished: 'finished',
  stopped: 'not_run',
  not_run: 'not_run',
  none: 'none',
} as const;

const stateRanks: Record<ListSummary['state'], number> = {
  adding: 7,
  running: 6,
  paused: 5,
  ended: 4,
  stopped: 3,
  finished: 2,
  not_run: 1,
  none: 0,
};

const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function rankSource({ source, isLive }: ListSummary) {
  return listSources.indexOf(source) + (isLive ? 1 : 0);
}

const orders: Record<SortKey, Order> = {
  name: (left, right) => names.compare(left.name, right.name),
  source: (left, right) => rankSource(left) - rankSource(right),
  leads: (left, right) => left.leadCount - right.leadCount,
  emails: (left, right) => (left.emailCount ?? -1) - (right.emailCount ?? -1),
  run: (left, right) => stateRanks[left.state] - stateRanks[right.state],
  changed: (left, right) => left.changedAt.getTime() - right.changedAt.getTime(),
  credits: (left, right) => left.spentMicros - right.spentMicros,
};

const risingKeys: readonly SortKey[] = ['name', 'source'];

const ordersByKey = new Map(Object.entries(orders));

function newestFirst(left: ListSummary, right: ListSummary) {
  return orders.changed(right, left) || (left.id < right.id ? -1 : 1);
}

function liveLast(left: ListSummary, right: ListSummary) {
  return Number(left.isLive) - Number(right.isLive);
}

function chooseOrder({ sort, direction }: ListQuery): Order {
  const order = sort === undefined ? undefined : ordersByKey.get(sort);
  if (sort === undefined || order === undefined) {
    return liveLast;
  }
  const isRising = (direction ?? (risingKeys.includes(sort) ? 'asc' : 'desc')) === 'asc';
  return isRising ? order : (left, right) => order(right, left);
}

function matchesName(name: string, search: string) {
  const folded = foldText(search);
  return (
    name.toLowerCase().includes(search.toLowerCase()) ||
    (folded !== '' && foldText(name).includes(folded))
  );
}

function isShown(list: ListSummary, { q, source, run }: ListQuery) {
  const madeFrom = list.isLive ? 'live' : list.source;
  const state = shownStates[list.state];
  return (
    matchesName(list.name, q) &&
    (source.length === 0 || source.includes(madeFrom)) &&
    (run.length === 0 || (state !== 'none' && run.includes(state)))
  );
}

export function arrangeLists(lists: readonly ListSummary[], query: ListQuery) {
  const matching = lists.filter((list) => isShown(list, query));
  const order = chooseOrder(query);
  const start = (query.page - 1) * listPageSize;
  return {
    totalCount: lists.length,
    matchCount: matching.length,
    shown: matching
      .toSorted((left, right) => order(left, right) || newestFirst(left, right))
      .slice(start, start + listPageSize),
  };
}

function describeActivity(
  { state, buildProgress }: ListSummary,
  runProgress: Progress | undefined,
): ListActivity {
  if (state === 'finished' || state === 'not_run' || state === 'none') {
    return { state };
  }
  const progress = state === 'adding' || state === 'stopped' ? buildProgress : runProgress;
  return { state, done: progress?.done ?? 0, total: progress?.total ?? 0 };
}

export function describeList(
  list: ListSummary,
  runProgress: Progress | undefined,
): ListPage['lists'][number] {
  const { id, name, source, isLive, leadCount, emailCount, changedAt, spentMicros } = list;
  return {
    id,
    name,
    source,
    isLive,
    leadCount,
    emailCount,
    activity: describeActivity(list, runProgress),
    changedAt: changedAt.toISOString(),
    spentMicros,
  };
}
