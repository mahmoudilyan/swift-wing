import type { ReactNode } from 'react';
import classes from './check-row.module.css';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import type { Optional } from './optional.ts';

export type CheckState = 'failed' | 'passed' | 'running' | 'skipped' | 'waiting';

export type CheckRowProps = { state: CheckState; name: string; note: ReactNode } & Optional<{
  action: ReactNode;
  help: ReactNode;
}>;

export type CheckListProps = { label: string; children: ReactNode } & Optional<{
  isBusy: boolean;
}>;

const looks: Record<CheckState, { icon: IconName; label: string }> = {
  failed: { icon: 'failed', label: 'Failed' },
  passed: { icon: 'check', label: 'In order' },
  running: { icon: 'running', label: 'Checking' },
  skipped: { icon: 'dash', label: 'Not checked' },
  waiting: { icon: 'queued', label: 'Waiting' },
};

export function CheckList({ label, children, isBusy }: CheckListProps) {
  return (
    <ul className={classes['list']} aria-label={label} aria-busy={flag(isBusy)}>
      {children}
    </ul>
  );
}

export function CheckRow({ state, name, note, action, help }: CheckRowProps) {
  const { icon, label } = looks[state];
  return (
    <li className={classes['item']} data-state={state}>
      <div className={classes['row']}>
        <div className={classes['body']}>
          <span className={classes['icon']}>
            <Icon name={icon} label={label} isSpinning={state === 'running'} />
          </span>
          <div className={classes['words']}>
            <span className={classes['name']}>{name}</span>
            <span className={classes['note']}>{note}</span>
          </div>
        </div>
        {action}
      </div>
      {help !== undefined && <div className={classes['help']}>{help}</div>}
    </li>
  );
}
