import classes from './chip.module.css';
import { flag } from './flag.ts';
import { Icon } from './icon.tsx';
import type { Optional } from './optional.ts';

export type ChipProps = { children: string } & Optional<{ onRemove: () => void }>;

export function Chip({ children, onRemove }: ChipProps) {
  return (
    <span className={classes['root']} data-removable={flag(onRemove !== undefined)}>
      <span className={classes['value']}>{children}</span>
      {onRemove !== undefined && (
        <button
          type="button"
          className={classes['remove']}
          aria-label={`Remove ${children}`}
          onClick={onRemove}
        >
          <Icon name="cross" size={12} />
        </button>
      )}
    </span>
  );
}
