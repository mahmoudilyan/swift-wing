import type { ReactNode } from 'react';
import { columnWidth } from './column-width.ts';
import classes from './data-table.module.css';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';

export type DataTableColumn = { key: string; width: number };

export type DataTableProps = {
  label: string;
  columns: readonly DataTableColumn[];
  children: ReactNode;
} & Optional<{ rowSize: 'dense' | 'tall'; isShownOnPhones: boolean }>;

export function DataTable({
  label,
  columns,
  children,
  rowSize = 'dense',
  isShownOnPhones,
}: DataTableProps) {
  const smallestWidth = columns.reduce((total, { width }) => total + width, 0);
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={classes['root']}
      data-row-size={rowSize}
      data-on-phones={flag(isShownOnPhones)}
    >
      <table className={classes['table']} style={{ minWidth: columnWidth(smallestWidth) }}>
        <colgroup>
          {columns.map(({ key, width }, index) => (
            <col key={key} style={index === 0 ? undefined : { width: columnWidth(width) }} />
          ))}
        </colgroup>
        {children}
      </table>
    </div>
  );
}
