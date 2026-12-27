import classes from './match-bar.module.css';
import { Meter } from './meter.tsx';

export type MatchBarProps = { name: string; value: string; share: number };

export function MatchBar({ name, value, share }: MatchBarProps) {
  return (
    <div className={classes['root']}>
      <div className={classes['line']}>
        <span className={classes['name']}>{name}</span>
        <span className={classes['value']}>{value}</span>
      </div>
      <Meter share={share} size="thick" />
    </div>
  );
}
