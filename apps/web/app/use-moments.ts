import type { Moments } from './describe-time.ts';
import { useNow } from './use-now.ts';
import { useTimeZone } from './use-time-zone.ts';

export function useMoments(loadedAt: number): Moments {
  return { now: useNow(loadedAt), timeZone: useTimeZone() };
}
