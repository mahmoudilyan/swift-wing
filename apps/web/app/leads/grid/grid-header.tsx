import type { LeadView, ListColumn } from '@swift-wing/shared';
import { ColumnHeader, SelectAllHeader } from '@swift-wing/ui';
import { describeProgress, isCountColumn, outputIcons } from '../describe-cell.ts';
import { headerRow } from './find-move.ts';
import type { Cursor } from './use-grid-places.ts';
import classes from './grid.module.css';

type GridHeaderProps = {
  columns: readonly ListColumn[];
  cursor: Cursor;
  view: LeadView;
  openColumnId: string | null;
  selectedCount: number;
  matchCount: number;
  signals: string | null;
  onOpenMenu: (column: ListColumn, trigger: HTMLElement) => void;
  onSelectAll: (isChosen: boolean) => void;
};

function readSort({ sort }: LeadView, key: number) {
  if (sort?.key !== key) {
    return undefined;
  }
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}

export function GridHeader({
  columns,
  cursor,
  view,
  openColumnId,
  selectedCount,
  matchCount,
  signals,
  onOpenMenu,
  onSelectAll,
}: GridHeaderProps) {
  const costIndex = columns.length + (signals === null ? 1 : 2);
  const tabIndexOf = (column: number) =>
    cursor.row === headerRow && cursor.column === column ? 0 : -1;
  return (
    <thead className={classes['header']}>
      <tr aria-rowindex={1} data-row={headerRow}>
        <SelectAllHeader
          label="Select every lead"
          checked={matchCount > 0 && selectedCount === matchCount}
          isMixed={selectedCount > 0 && selectedCount < matchCount}
          disabled={matchCount === 0}
          onChange={onSelectAll}
          tabIndex={tabIndexOf(0)}
        />
        {columns.map((column, position) => (
          <ColumnHeader
            key={column.id}
            aria-colindex={position + 2}
            align={isCountColumn(column) ? 'end' : 'start'}
            icon={column.output === null ? undefined : outputIcons[column.output]}
            progress={describeProgress(column)}
            sort={readSort(view, column.key)}
            buttonTabIndex={tabIndexOf(position + 1)}
            isMenuOpen={openColumnId === column.id}
            onOpenMenu={(trigger) => {
              onOpenMenu(column, trigger);
            }}
          >
            {column.name}
          </ColumnHeader>
        ))}
        {signals !== null && (
          <ColumnHeader
            icon="signals"
            progress={signals}
            aria-colindex={columns.length + 2}
            tabIndex={tabIndexOf(columns.length + 1)}
          >
            Latest signal
          </ColumnHeader>
        )}
        <ColumnHeader align="end" aria-colindex={costIndex + 1} tabIndex={tabIndexOf(costIndex)}>
          Credits
        </ColumnHeader>
      </tr>
    </thead>
  );
}
