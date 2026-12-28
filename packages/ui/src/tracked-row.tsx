import type { ReactNode } from 'react';
import { ColumnHeader } from './column-header.tsx';
import type { DataTableColumn } from './data-table.tsx';
import { formatAmount } from './edit-amount.ts';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';
import { StatusBadge } from './status-badge.tsx';
import type { BadgeStatus } from './status-badge.tsx';
import { TableCell } from './table-cell.tsx';
import { SwitchCell } from './table-cells.tsx';
import { TableRow } from './table-row.tsx';
import classes from './tracked-row.module.css';

const creditColumn: DataTableColumn = { key: 'credits', width: 88 };

export function listTrackedColumns(hasCredits: boolean): readonly DataTableColumn[] {
  return [
    { key: 'name', width: 240, isGrowing: true },
    { key: 'watches', width: 248 },
    { key: 'then', width: 236 },
    { key: 'use', width: 96 },
    { key: 'check', width: 232 },
    { key: 'month', width: 104 },
    ...(hasCredits ? [creditColumn] : []),
  ];
}

export function TrackedHeader({ hasCredits }: { hasCredits: boolean }) {
  return (
    <thead>
      <tr>
        <ColumnHeader>Signal</ColumnHeader>
        <ColumnHeader>Watches</ColumnHeader>
        <ColumnHeader>Then</ColumnHeader>
        <ColumnHeader>In use</ColumnHeader>
        <ColumnHeader>Last check</ColumnHeader>
        <ColumnHeader align="end">This month</ColumnHeader>
        {hasCredits && <ColumnHeader align="end">Credits</ColumnHeader>}
      </tr>
    </thead>
  );
}

export type TrackedRowProps = {
  name: string;
  watches: string;
  actions: string;
  isOn: boolean;
  onSwitch: (isOn: boolean) => void;
  status: BadgeStatus;
  words: string;
  monthCount: number;
  link: (name: ReactNode) => ReactNode;
} & Optional<{ credits: string; hasNoActions: boolean; isSwitchDisabled: boolean }>;

export function TrackedRow({
  name,
  watches,
  actions,
  isOn,
  onSwitch,
  status,
  words,
  monthCount,
  link,
  credits,
  hasNoActions,
  isSwitchDisabled,
}: TrackedRowProps) {
  return (
    <TableRow>
      <TableCell look="name" title={name}>
        {link(
          <bdi className={classes['name']} data-off={flag(!isOn)}>
            {name}
          </bdi>,
        )}
      </TableCell>
      <TableCell>{watches}</TableCell>
      <TableCell look={hasNoActions === true ? 'note' : 'plain'}>{actions}</TableCell>
      <SwitchCell
        label={`${name} in use`}
        checked={isOn}
        disabled={isSwitchDisabled}
        onChange={onSwitch}
      />
      <TableCell title={words}>
        <StatusBadge status={status}>{words}</StatusBadge>
      </TableCell>
      <TableCell align="end">{formatAmount(monthCount)}</TableCell>
      {credits !== undefined && <TableCell look="cost">{credits}</TableCell>}
    </TableRow>
  );
}
