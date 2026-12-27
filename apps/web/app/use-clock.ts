import { useSyncExternalStore } from 'react';

const step = 10_000;

function listenToClock(tell: () => void) {
  const timer = setInterval(tell, step);
  return () => {
    clearInterval(timer);
  };
}

function readClock() {
  return Math.floor(Date.now() / step) * step;
}

function listenToNothing() {
  return () => undefined;
}

export function useClock(loadedAt: string) {
  const now = useSyncExternalStore(listenToClock, readClock, () => new Date(loadedAt).getTime());
  const isInBrowser = useSyncExternalStore(
    listenToNothing,
    () => true,
    () => false,
  );
  return { now: new Date(now), timeZone: isInBrowser ? undefined : 'UTC' };
}
