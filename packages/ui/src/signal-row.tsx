import { VisuallyHidden } from '@mantine/core';
import type { ReactNode } from 'react';
import { ColumnHeader } from './column-header.tsx';
import type { DataTableColumn } from './data-table.tsx';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';
import classes from './signal-row.module.css';
import { Skeleton } from './skeleton.tsx';
import { StatusBadge } from './status-badge.tsx';
import type { BadgeStatus } from './status-badge.tsx';
import { TableCell } from './table-cell.tsx';
import { TableRow } from './table-row.tsx';

export const signalColumns: readonly DataTableColumn[] = [
  { key: 'when', width: 136 },
  { key: 'company', width: 216 },
  { key: 'event', width: 320, isGrowing: true },
  { key: 'source', width: 196 },
  { key: 'action', width: 340 },
];

export function SignalHeader() {
  return (
    <thead>
      <tr>
        <ColumnHeader>When</ColumnHeader>
        <ColumnHeader>Company</ColumnHeader>
        <ColumnHeader>What happened</ColumnHeader>
        <ColumnHeader>How we know</ColumnHeader>
        <ColumnHeader>What Swiftwing did</ColumnHeader>
      </tr>
    </thead>
  );
}

export type SignalRowProps = {
  time: string;
  at: string;
  company: string;
  event: string;
  source: string;
  status: BadgeStatus;
  words: string;
  link: (company: ReactNode) => ReactNode;
} & Optional<{ fix: ReactNode; isNew: boolean; isSelected: boolean; isWrong: boolean }>;

export function SignalRow({
  time,
  at,
  company,
  event,
  source,
  status,
  words,
  link,
  fix,
  isNew,
  isSelected,
  isWrong,
}: SignalRowProps) {
  return (
    <TableRow isSelected={isSelected}>
      <TableCell look="note" title={time}>
        <span className={classes['time']} data-new={flag(isNew)}>
          {isNew === true && (
            <span className={classes['dot']}>
              <VisuallyHidden>New</VisuallyHidden>
            </span>
          )}
          <time dateTime={at}>{time}</time>
        </span>
      </TableCell>
      <TableCell look="name" title={company}>
        {link(
          <bdi className={classes['company']} data-wrong={flag(isWrong)}>
            {company}
          </bdi>,
        )}
      </TableCell>
      <TableCell>{event}</TableCell>
      <TableCell look="note">{source}</TableCell>
      <TableCell title={words}>
        <span className={classes['action']}>
          <StatusBadge status={status}>{words}</StatusBadge>
          {fix !== undefined && <span className={classes['fix']}>{fix}</span>}
        </span>
      </TableCell>
    </TableRow>
  );
}

const barWidths = [
  [72, 124, 212, 92, 188],
  [72, 88, 168, 92, 188],
  [72, 108, 212, 92, 132],
  [72, 124, 236, 112, 188],
  [72, 96, 212, 92, 188],
  [72, 124, 180, 92, 208],
  [72, 136, 212, 64, 188],
  [72, 124, 152, 92, 156],
];

export function LoadingSignalRow({ index }: { index: number }) {
  const widths = barWidths[index % barWidths.length] ?? [];
  return (
    <tr aria-hidden="true">
      {signalColumns.map(({ key }, column) => (
        <TableCell key={key}>
          <Skeleton width={`${widths[column] ?? 0}px`} height="8px" />
        </TableCell>
      ))}
    </tr>
  );
}
