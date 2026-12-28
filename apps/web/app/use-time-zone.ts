import { useSyncExternalStore } from 'react';

const neverChanges = () => () => undefined;

export function useTimeZone() {
  return useSyncExternalStore(
    neverChanges,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => 'UTC',
  );
}
