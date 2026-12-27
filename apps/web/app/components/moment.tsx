import { formatMoment } from '@swift-wing/shared';
import { useSyncExternalStore } from 'react';

const neverChanges = () => () => undefined;
const readTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const readServerTimeZone = () => 'UTC';

export function useMoments() {
  const timeZone = useSyncExternalStore(neverChanges, readTimeZone, readServerTimeZone);
  const format = (at: string) => formatMoment(new Date(at), { now: new Date(), timeZone });
  return { format, formatDay: (at: string) => format(at).replace(/, [\d:]+$/u, '') };
}

export function Moment({ at }: { at: string }) {
  const { format } = useMoments();
  return <time dateTime={at}>{format(at)}</time>;
}
