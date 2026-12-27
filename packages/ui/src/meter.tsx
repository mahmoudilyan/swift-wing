import classes from './meter.module.css';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';

export type MeterProps = { share: number } & Optional<{ size: 'thin' | 'thick' }>;

export function Meter({ share, size = 'thin' }: MeterProps) {
  const shown = Number.isNaN(share) ? 0 : Math.min(1, Math.max(0, share));
  return (
    <div className={classes['root']} data-size={size} aria-hidden="true">
      <div
        className={classes['fill']}
        data-started={flag(shown > 0)}
        style={{ width: `${shown * 100}%` }}
      />
    </div>
  );
}
