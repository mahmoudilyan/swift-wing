import { emptyLeadView } from '@swift-wing/shared';
import type { Lead, ListColumn, ListHead, RunSummary } from '@swift-wing/shared';
import type { LoadedList } from './list-state.ts';

export const idOf = (kind: number, index: number) =>
  `0193b4c0-000${kind}-7000-8000-${String(index).padStart(12, '0')}`;

export function makeLead(index: number, change: Partial<Lead> = {}): Lead {
  return {
    id: idOf(1, index + 1),
    number: index + 1,
    values: { 1: `Lead ${index + 1}`, 2: 'Alder & Rowe' },
    cells: {},
    costMicros: null,
    latestSignal: null,
    ...change,
  };
}

export function makeColumn(key: number, change: Partial<ListColumn> = {}): ListColumn {
  return {
    id: idOf(2, key),
    key,
    name: `Column ${key}`,
    kind: 'text',
    field: null,
    width: 180,
    output: null,
    failedCount: 0,
    progress: null,
    ...change,
  };
}

export const listColumns = [
  makeColumn(1, { name: 'Name', field: 'name' }),
  makeColumn(2, { name: 'Company', field: 'company' }),
  makeColumn(3, {
    name: 'Work email',
    field: 'work_email',
    kind: 'waterfall',
    output: 'work_email',
    progress: { state: 'not_run', done: 0, total: 0, found: 0 },
  }),
];

export function makeRun(change: Partial<RunSummary> = {}): RunSummary {
  return {
    id: idOf(3, 1),
    revision: 1,
    columnId: idOf(2, 3),
    columnName: 'Work email',
    output: 'work_email',
    status: 'running',
    pauseReason: null,
    leadCount: 120,
    doneCount: 15,
    found: 13,
    noMatch: 1,
    failed: 1,
    skipped: 0,
    spentMicros: 92_000,
    limitMicros: 500_000,
    createdAt: '2026-12-23T16:05:00.000Z',
    finishedAt: null,
    ...change,
  };
}

export function makeHead(change: Partial<ListHead> = {}): ListHead {
  return {
    id: idOf(4, 1),
    name: 'Operations leaders, spring outbound',
    source: 'csv',
    isLive: false,
    isEnrichmentAvailable: true,
    leadCount: 500,
    signalLeadCount: 0,
    build: null,
    columns: listColumns,
    runBar: null,
    usage: { spentMicros: 5_653_000, allowanceMicros: 10_000_000 },
    ...change,
  };
}

export function makeList(change: Partial<LoadedList> = {}): LoadedList {
  return {
    head: makeHead(),
    page: { leads: Array.from({ length: 200 }, (_, index) => makeLead(index)), matchCount: 500 },
    view: emptyLeadView,
    loadedAt: Date.parse('2026-12-23T16:05:00.000Z'),
    ...change,
  };
}
