import { listQuerySchema } from '@swift-wing/shared';
import type { ListQuery } from '@swift-wing/shared';

export type ListSortKey = NonNullable<ListQuery['sort']>;

const risingKeys: readonly ListSortKey[] = ['name', 'source'];

export const listFilterLabels = {
  source: {
    csv: 'CSV',
    people_search: 'People search',
    leads: 'Your leads',
    technology: 'Companies',
    live: 'Your leads, live',
  },
  run: {
    running: 'Running',
    paused: 'Paused',
    ended: 'Ended',
    finished: 'Finished',
    not_run: 'Not run',
  },
} as const;

export function readListView(search: string) {
  return listQuerySchema.parse(Object.fromEntries(new URLSearchParams(search)));
}

export function writeListView({ q, source, run, sort, direction, page }: ListQuery) {
  const parameters = new URLSearchParams();
  const values = {
    q,
    source: source.join(','),
    run: run.join(','),
    sort,
    direction: sort === undefined ? undefined : direction,
    page: page === 1 ? undefined : String(page),
  };
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') {
      parameters.set(name, value);
    }
  }
  const text = parameters.toString();
  return text === '' ? '' : `?${text}`;
}

function firstDirection(key: ListSortKey) {
  return risingKeys.includes(key) ? 'asc' : 'desc';
}

export function readSort({ sort, direction }: ListQuery, key: ListSortKey) {
  if (sort !== key) {
    return undefined;
  }
  return (direction ?? firstDirection(key)) === 'asc' ? 'ascending' : 'descending';
}

export function sortBy(view: ListQuery, key: ListSortKey) {
  const current = readSort(view, key);
  if (current === undefined) {
    return { sort: key, direction: firstDirection(key) } as const;
  }
  return { sort: key, direction: current === 'ascending' ? 'desc' : 'asc' } as const;
}

export function toggleFilter<Value>(chosen: readonly Value[], value: Value, isChosen: boolean) {
  return isChosen ? [...chosen, value] : chosen.filter((other) => other !== value);
}

export function countFilters({ source, run }: Pick<ListQuery, 'run' | 'source'>) {
  return source.length + run.length;
}

export function isNarrowed(view: ListQuery) {
  return view.q !== '' || countFilters(view) > 0;
}
