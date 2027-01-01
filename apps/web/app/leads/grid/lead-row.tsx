import { formatCreditCount } from '@swift-wing/shared';
import type { Lead, ListColumn } from '@swift-wing/shared';
import { EnrichedCell, IconButton, NumberCell, TableCell, TableRow } from '@swift-wing/ui';
import { memo } from 'react';
import { Link } from 'react-router';
import { formatNumber } from '../../format-count.ts';
import {
  describeStatus,
  isCountColumn,
  nameLead,
  readCell,
  readValue,
  showValue,
} from '../describe-cell.ts';
import { draftKey } from '../store/list-state.ts';
import type { Draft } from '../store/list-state.ts';
import { CellEditor } from './cell-editor.tsx';
import type { EditEnd } from './cell-editor.tsx';
import classes from './grid.module.css';

export type CellReference = { lead: Lead; column: ListColumn; index: number };
export type OpenEditor = { leadId: string; columnId: string; text: string | null };

export type RowActions = {
  retry: (cell: CellReference) => void;
  save: (cell: CellReference, value: string, end: EditEnd) => void;
  cancel: (cell: CellReference) => void;
};

type LeadRowProps = {
  lead: Lead;
  index: number;
  columns: readonly ListColumn[];
  activeColumn: number | null;
  signalWords: string | null;
  isPicked: boolean;
  isSelected: boolean;
  canRetry: boolean;
  editor: OpenEditor | null;
  drafts: ReadonlyMap<string, Draft> | null;
  actions: RowActions;
};

type CellProps = {
  row: LeadRowProps;
  column: ListColumn;
  columnIndex: number;
};

const ignore = () => undefined;

function describePlace({ activeColumn, isPicked }: LeadRowProps, columnIndex: number) {
  const isActive = activeColumn === columnIndex;
  return {
    'aria-colindex': columnIndex + 1,
    tabIndex: isActive ? 0 : -1,
    state: isActive && isPicked ? ('selected' as const) : undefined,
  };
}

function readDraft({ drafts, lead }: LeadRowProps, column: ListColumn) {
  return drafts?.get(draftKey(lead.id, column.id));
}

function readShown(row: LeadRowProps, column: ListColumn) {
  return readDraft(row, column)?.value ?? readValue(row.lead, column);
}

function describeTry(row: LeadRowProps, column: ListColumn) {
  const { status, tryNumber } = readCell(row.lead, column);
  return status === 'trying_again' && tryNumber !== null ? `Try ${tryNumber}` : undefined;
}

function LookupCell({ row, column, columnIndex }: CellProps) {
  const { actions, canRetry, columns, index, lead } = row;
  const value = readShown(row, column);
  const described = value === '' ? describeStatus(readCell(lead, column), column.output) : null;
  const shown = showValue(value, column.field);
  const retry = () => {
    actions.retry({ lead, column, index });
  };
  return (
    <EnrichedCell
      {...describePlace(row, columnIndex)}
      role="gridcell"
      className={columnIndex === 1 ? classes['first'] : undefined}
      align={isCountColumn(column) ? ('end' as const) : undefined}
      value={shown.text}
      status={described?.status}
      words={described?.words}
      note={value === '' ? describeTry(row, column) : shown.note}
      retryTabIndex={-1}
      retryLabel={`Retry ${column.name} for ${nameLead(lead, columns)}`}
      onRetry={described?.status === 'failed' && canRetry ? retry : undefined}
    />
  );
}

function isOpenAt({ editor, lead }: LeadRowProps, column: ListColumn) {
  return editor?.leadId === lead.id && editor.columnId === column.id;
}

function findEditor(row: LeadRowProps, column: ListColumn) {
  const isFocused = isOpenAt(row, column);
  const draft = readDraft(row, column);
  const problem = draft?.problem ?? null;
  if (!isFocused && problem === null) {
    return null;
  }
  const typed = isFocused ? row.editor?.text : null;
  return { isFocused, problem, value: draft?.value ?? typed ?? readValue(row.lead, column) };
}

type NamePartProps = { name: string; value: string };

function NamePart({ name, value }: NamePartProps) {
  return (
    <span className={classes['name']}>
      <span className={classes['nameText']}>{value}</span>
      <IconButton
        icon="more"
        label={`Actions for ${name}`}
        aria-haspopup="menu"
        tabIndex={-1}
        data-row-menu=""
        className={classes['more']}
      />
    </span>
  );
}

function TextCell({ row, column, columnIndex }: CellProps) {
  const { actions, columns, index, lead } = row;
  const { state, ...place } = describePlace(row, columnIndex);
  const isFirst = columnIndex === 1;
  const editor = findEditor(row, column);
  const name = nameLead(lead, columns);
  const shared = {
    ...place,
    look: isFirst ? ('name' as const) : ('plain' as const),
    role: isFirst ? 'rowheader' : 'gridcell',
    className: isFirst ? classes['first'] : undefined,
  };
  if (editor !== null) {
    const cell = { lead, column, index };
    return (
      <TableCell {...shared} state="editing">
        <CellEditor
          key={editor.problem}
          label={`${column.name} for ${name}`}
          value={editor.value}
          problem={editor.problem}
          isFocused={editor.isFocused}
          onCancel={() => {
            actions.cancel(cell);
          }}
          onSave={(next, end) => {
            actions.save(cell, next, end);
          }}
        />
      </TableCell>
    );
  }
  const value = readShown(row, column);
  return (
    <TableCell {...shared} state={state} title={value === '' ? undefined : value}>
      {isFirst ? <NamePart name={name} value={value} /> : value}
    </TableCell>
  );
}

function SignalCell({ row }: { row: LeadRowProps }) {
  const { columns, lead, signalWords } = row;
  if (signalWords === null) {
    return null;
  }
  return (
    <TableCell {...describePlace(row, columns.length + 1)} role="gridcell" title={signalWords}>
      {lead.latestSignal !== null && (
        <Link
          to={`/signals/hits/${lead.latestSignal.hitId}`}
          tabIndex={-1}
          className={classes['signal']}
        >
          {signalWords}
        </Link>
      )}
    </TableCell>
  );
}

export const LeadRow = memo(function LeadRow(row: LeadRowProps) {
  const { columns, index, isSelected, lead, signalWords } = row;
  const costIndex = columns.length + (signalWords === null ? 1 : 2);
  return (
    <TableRow
      isSelected={isSelected}
      aria-rowindex={index + 2}
      aria-selected={isSelected}
      data-row={index}
    >
      <NumberCell
        {...describePlace(row, 0)}
        role="gridcell"
        className={classes['number']}
        number={lead.number}
        label={`Select lead ${formatNumber(lead.number)}`}
        isSelected={isSelected}
        onSelect={ignore}
        checkboxTabIndex={-1}
      />
      {columns.map((column, position) => {
        const Cell = column.kind === 'waterfall' ? LookupCell : TextCell;
        return <Cell key={column.id} row={row} column={column} columnIndex={position + 1} />;
      })}
      <SignalCell row={row} />
      <TableCell {...describePlace(row, costIndex)} role="gridcell" look="cost">
        {lead.costMicros === null ? '' : formatCreditCount(lead.costMicros)}
      </TableCell>
    </TableRow>
  );
});

type WaitingRowProps = Pick<LeadRowProps, 'activeColumn' | 'index'> & {
  columnCount: number;
  isNumbered: boolean;
};

export function WaitingRow({ activeColumn, columnCount, index, isNumbered }: WaitingRowProps) {
  const cells = Array.from({ length: columnCount }, (_, position) => position);
  return (
    <TableRow aria-rowindex={index + 2} aria-busy="true" data-row={index}>
      {cells.map((position) => (
        <TableCell
          key={position}
          role="gridcell"
          look={position === 0 ? 'number' : 'plain'}
          aria-colindex={position + 1}
          tabIndex={activeColumn === position ? 0 : -1}
          className={classes[['number', 'first'][position] ?? 'rest']}
        >
          {position === 0 && isNumbered ? formatNumber(index + 1) : ''}
        </TableCell>
      ))}
    </TableRow>
  );
}
