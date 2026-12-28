import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import type { Optional } from './optional.ts';
import classes from './status-badge.module.css';

const looks = {
  done: { icon: 'check', words: 'Finished' },
  running: { icon: 'running', words: 'Running' },
  none: { icon: 'dash', words: 'No match' },
  failed: { icon: 'failed', words: 'Failed' },
  queued: { icon: 'queued', words: 'Queued' },
  retrying: { icon: 'retry', words: 'Retrying' },
  capped: { icon: 'limit', words: 'Stopped at cap' },
  paused: { icon: 'pause', words: 'Paused' },
  held: { icon: 'held', words: 'Held back' },
  ended: { icon: 'cross', words: 'Ended' },
} as const satisfies Record<string, { icon: IconName; words: string }>;

export type BadgeStatus = keyof typeof looks;
export type StatusBadgeProps = { status: BadgeStatus } & Optional<{
  children: string;
  isTight: boolean;
}>;

export function StatusBadge({ status, children, isTight }: StatusBadgeProps) {
  const { icon, words } = looks[status];
  return (
    <span className={classes['root']} data-status={status} data-tight={flag(isTight)}>
      <span className={classes['mark']}>
        <Icon name={icon} size={14} isSpinning={status === 'running'} />
      </span>
      <span className={classes['words']}>{children ?? words}</span>
    </span>
  );
}
