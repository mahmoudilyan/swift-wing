import { formatChanged } from '../format-changed.ts';
import { useClock } from '../use-clock.ts';

type ChangedTimeProps = { changedAt: string; loadedAt: string };

export function ChangedTime({ changedAt, loadedAt }: ChangedTimeProps) {
  const clock = useClock(loadedAt);
  return <time dateTime={changedAt}>{formatChanged(new Date(changedAt), clock)}</time>;
}
