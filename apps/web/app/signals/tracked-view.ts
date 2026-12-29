import { offeredSignalKinds, signalKinds } from '@swift-wing/shared';
import type { SignalKind, TrackedSignal } from '@swift-wing/shared';

export const trackedStates = ['on', 'off', 'failing'] as const;
export type TrackedState = (typeof trackedStates)[number];
export type TrackedFilter = SignalKind | TrackedState;
const trackedFilters: readonly TrackedFilter[] = [...signalKinds, ...trackedStates];

export const trackedStateLabels: Record<TrackedState, string> = {
  on: 'In use',
  off: 'Off',
  failing: 'Needs a look',
};

export type TrackedView = { search: string; filters: readonly TrackedFilter[] };

export function readTrackedView(parameters: URLSearchParams): TrackedView {
  const asked = (parameters.get('view') ?? '').split(',');
  return {
    search: (parameters.get('q') ?? '').trim(),
    filters: trackedFilters.filter((filter) => asked.includes(filter)),
  };
}

export function writeTrackedView({ filters, search }: TrackedView) {
  return new URLSearchParams([
    ...(search === '' ? [] : [['q', search]]),
    ...(filters.length === 0 ? [] : [['view', filters.join(',')]]),
  ]);
}

export function toggleTrackedFilter(
  filters: readonly TrackedFilter[],
  filter: TrackedFilter,
  isChosen: boolean,
) {
  return trackedFilters.filter((option) =>
    option === filter ? isChosen : filters.includes(option),
  );
}

const troubles: readonly TrackedSignal['check']['state'][] = [
  'site_deleted',
  'list_deleted',
  'failing',
  'silent',
  'limit_reached',
  'no_credits',
  'account_missing',
  'account_signed_out',
  'account_refused',
  'hubspot_not_ready',
  'hubspot_silent',
];

export function matchesTrackedFilter(signal: TrackedSignal, filter: TrackedFilter) {
  switch (filter) {
    case 'on':
      return signal.enabled;
    case 'off':
      return !signal.enabled;
    case 'failing':
      return troubles.includes(signal.check.state);
    default:
      return signal.kind === filter;
  }
}

export function listKindChoices(
  signals: readonly TrackedSignal[],
  filters: readonly TrackedFilter[],
) {
  return signalKinds.filter(
    (kind) =>
      offeredSignalKinds.includes(kind) ||
      filters.includes(kind) ||
      signals.some((signal) => signal.kind === kind),
  );
}

function foldText(text: string) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

function matchesOne(
  signal: TrackedSignal,
  filters: readonly TrackedFilter[],
  group: readonly TrackedFilter[],
) {
  const chosen = filters.filter((filter) => group.includes(filter));
  return chosen.length === 0 || chosen.some((filter) => matchesTrackedFilter(signal, filter));
}

export function pickTracked(signals: readonly TrackedSignal[], { filters, search }: TrackedView) {
  const wanted = foldText(search);
  return signals.filter(
    (signal) =>
      foldText(`${signal.name} ${signal.watches}`).includes(wanted) &&
      matchesOne(signal, filters, signalKinds) &&
      matchesOne(signal, filters, trackedStates),
  );
}
