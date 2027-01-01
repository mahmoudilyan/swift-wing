import type { ComponentPropsWithRef } from 'react';
import classes from './enriched-cell.module.css';
import type { Optional } from './optional.ts';
import { StatusBadge } from './status-badge.tsx';
import type { BadgeStatus } from './status-badge.tsx';
import { TableCell } from './table-cell.tsx';
import type { CellState } from './table-cell.tsx';

type OwnProps = Optional<{
  value: string;
  status: BadgeStatus;
  words: string;
  note: string;
  onRetry: () => void;
  retryTabIndex: number;
  retryLabel: string;
  align: 'start' | 'end';
  state: CellState;
}>;

export type EnrichedCellProps = OwnProps & Omit<ComponentPropsWithRef<'td'>, 'align' | 'children'>;

const cellWords: Partial<Record<BadgeStatus, string>> = {
  running: 'Looking up',
  retrying: 'Trying again',
  done: 'Found',
};

function CellAnswer({ status, value, words }: Pick<OwnProps, 'status' | 'value' | 'words'>) {
  if (value !== undefined && value !== '') {
    return <span className={classes['value']}>{value}</span>;
  }
  return status === undefined ? null : (
    <StatusBadge status={status}>{words ?? cellWords[status]}</StatusBadge>
  );
}

export function EnrichedCell({
  value,
  status,
  words,
  note,
  onRetry,
  retryTabIndex,
  retryLabel,
  align,
  state,
  ...rest
}: EnrichedCellProps) {
  const isFilled = value !== undefined && value !== '';
  const side = isFilled && align !== undefined ? { align } : {};
  return (
    <TableCell {...rest} state={state} {...side} title={value}>
      <span className={classes['root']} data-align={isFilled ? align : undefined}>
        <CellAnswer value={value} status={status} words={words} />
        {note !== undefined && <span className={classes['note']}>{note}</span>}
        {onRetry !== undefined && (
          <button
            type="button"
            className={classes['retry']}
            onClick={onRetry}
            tabIndex={retryTabIndex}
            aria-label={retryLabel}
          >
            Retry
          </button>
        )}
      </span>
    </TableCell>
  );
}
