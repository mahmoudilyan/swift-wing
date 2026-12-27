import type { Optional } from './optional.ts';
import classes from './run-event.module.css';

export type RunEventProps = Optional<{
  time: string;
  label: string;
  state: 'saved' | 'failed' | 'current' | 'ahead';
}>;

export function RunEvent({ time, label, state = 'saved' }: RunEventProps) {
  return (
    <div className={classes['root']} data-state={state}>
      <span className={classes['rail']} />
      <span className={classes['marker']} />
      <span className={classes['time']}>{time}</span>
      <span className={classes['label']}>{label}</span>
    </div>
  );
}
