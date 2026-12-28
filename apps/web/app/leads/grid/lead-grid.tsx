import type { Lead, ListColumn } from '@swift-wing/shared';
import { useEffect, useMemo, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { useStableCallback } from '../../use-stable-callback.ts';
import { formatNumber } from '../../format-count.ts';
import { readValue, readWidth } from '../describe-cell.ts';
import { describeLatestSignal } from '../describe-latest-signal.ts';
import { writeQuery } from '../list-address.ts';
import { useList } from '../list-context.tsx';
import type { MenuSpot } from '../menus/anchored-menu.tsx';
import { isSelected } from '../selection.ts';
import { findLeadAt } from '../store/list-state.ts';
import { useRowWindow } from '../use-row-window.ts';
import { findMove, headerRow } from './find-move.ts';
import type { Place } from './find-move.ts';
import { GridHeader } from './grid-header.tsx';
import classes from './grid.module.css';
import { LeadRow, WaitingRow } from './lead-row.tsx';
import type { CellReference, OpenEditor, RowActions } from './lead-row.tsx';
import { useEditing } from './use-editing.ts';
import { countPageRows, rowRem, useGridPlaces, useShownColumn } from './use-grid-places.ts';
import { useKeptFocus } from './use-kept-focus.ts';
import { useTicks } from './use-ticks.ts';

export type GridMenu =
  | { kind: 'column'; column: ListColumn; spot: MenuSpot }
  | { kind: 'lead'; lead: Lead; spot: MenuSpot };

type LeadGridProps = {
  hasPanel: boolean;
  shownColumnId: string | null | undefined;
  menu: GridMenu | null;
  onOpenMenu: (menu: GridMenu) => void;
  onOpenLead: (lead: Lead, column: ListColumn) => void;
  onOpenSignal: (hitId: string) => void;
  onFollow: (lead: Lead, column: ListColumn | undefined) => void;
  onClosePanel: () => void;
};

const signalWidth = 220;
const remOf = (pixels: number) => `${pixels / 16}rem`;
const isCommandPress = ({ ctrlKey, metaKey }: KeyboardEvent) => ctrlKey || metaKey;
const isTyping = (event: KeyboardEvent) =>
  event.key.length === 1 && !isCommandPress(event) && !event.altKey;

function findPlace(target: EventTarget): Place | null {
  const cell = target instanceof Element ? target.closest('td, th') : null;
  const row = cell?.parentElement?.dataset['row'];
  return cell instanceof HTMLTableCellElement && row !== undefined
    ? { row: Number(row), column: cell.cellIndex }
    : null;
}

function showTop(scroller: HTMLElement | null) {
  if (scroller !== null) {
    scroller.scrollTop = 0;
  }
}

function Gap({ rows, columnCount }: { rows: number; columnCount: number }) {
  return rows > 0 ? (
    <tr aria-hidden="true" className={classes['gap']} style={{ height: `${rows * rowRem}rem` }}>
      <td colSpan={columnCount} />
    </tr>
  ) : null;
}

function listShownRows({ first, last }: { first: number; last: number }, active: number) {
  const rows = Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
  if (active < 0 || rows.includes(active)) {
    return rows;
  }
  return active < first ? [active, ...rows] : [...rows, active];
}

export function LeadGrid({
  hasPanel,
  menu,
  onClosePanel,
  onFollow,
  onOpenLead,
  onOpenMenu,
  onOpenSignal,
  shownColumnId,
}: LeadGridProps) {
  const { moments, runs, selection, selectedCount, state, store, view } = useList();
  const { columns, isLive, leadCount, name, signalLeadCount } = state.head;
  const hasSignals = signalLeadCount > 0;
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [table, setTable] = useState<HTMLTableElement | null>(null);
  const [rows, setRows] = useState<HTMLElement | null>(null);
  const rowCount = state.matchCount;
  const columnCount = columns.length + (hasSignals ? 3 : 2);
  const shown = useRowWindow({ rows, scroller, rowRem, rowCount });
  const places = useGridPlaces({ scroller, table, size: { rowCount, columnCount } });
  const { cursor } = places;
  useShownColumn({
    column: columns.findIndex(({ id }) => id === shownColumnId) + 1,
    scroller,
    table,
  });
  const keptFocus = useKeptFocus(places.focusAgain);
  const ticks = useTicks();
  const editing = useEditing(places);
  const isEditable = !isLive;

  const { first, isVisible, last } = shown;
  useEffect(() => {
    if (isVisible) {
      store.show({ first, last });
    }
  }, [first, isVisible, last, store]);

  const startAgain = useStableCallback(() => {
    showTop(scroller);
    places.forget();
  });
  const shownQuery = writeQuery(state.view);
  useEffect(() => {
    startAgain();
  }, [shownQuery, startAgain]);

  const findColumn = (place: Place) => columns[place.column - 1];
  const cancel = useStableCallback(editing.cancel);
  const save = useStableCallback(editing.save);
  const retry = useStableCallback(({ column, lead }: CellReference) => {
    void runs.retryCell(lead, column);
  });
  const actions = useMemo<RowActions>(() => ({ cancel, retry, save }), [cancel, retry, save]);

  function edit(place: Place, text: string | null) {
    const lead = findLeadAt(state, place.row);
    const column = findColumn(place);
    if (isEditable && lead !== undefined && column?.kind === 'text') {
      places.pick(place);
      editing.open({ leadId: lead.id, columnId: column.id, text });
      return true;
    }
    return false;
  }

  function openPlace(place: Place) {
    const lead = findLeadAt(state, place.row);
    const column = findColumn(place);
    if (lead !== undefined && column?.kind === 'waterfall') {
      onOpenLead(lead, column);
      return true;
    }
    if (hasSignals && place.column === columns.length + 1 && lead?.latestSignal) {
      onOpenSignal(lead.latestSignal.hitId);
      return true;
    }
    return false;
  }

  function openLeadMenu(place: Place, spot: MenuSpot) {
    const lead = findLeadAt(state, place.row);
    if (lead !== undefined) {
      places.pick(place);
      onOpenMenu({ kind: 'lead', lead, spot });
    }
  }

  function tickPlace(place: Place) {
    ticks.tick(place.row);
    return true;
  }

  function press(place: Place, event: KeyboardEvent): boolean {
    switch (event.key) {
      case 'Enter':
      case 'F2':
        return place.column === 0 ? tickPlace(place) : openPlace(place) || edit(place, null);
      case ' ':
        return tickPlace(place);
      case 'Delete':
      case 'Backspace':
        return isEditable && editing.clear(findLeadAt(state, place.row), findColumn(place));
      default:
        return isTyping(event) && edit(place, event.key);
    }
  }

  function move(place: Place, event: KeyboardEvent): boolean {
    const next = findMove({ key: event.key, isCommand: isCommandPress(event) }, place, {
      rowCount,
      columnCount,
      pageRows: countPageRows(scroller),
    });
    if (next === null) {
      return false;
    }
    places.moveTo(next);
    const isVertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    if (event.shiftKey && isVertical && place.row !== headerRow && next.row !== headerRow) {
      ticks.extend(place.row, next.row);
    } else {
      ticks.release();
    }
    const lead = findLeadAt(state, next.row);
    if (hasPanel && lead !== undefined) {
      onFollow(lead, findColumn(next));
    }
    return true;
  }

  function handleKey(event: KeyboardEvent<HTMLTableElement>) {
    const place = findPlace(event.target);
    if (place === null || event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape' && hasPanel) {
      onClosePanel();
      return;
    }
    if (event.key.toLowerCase() === 'a' && isCommandPress(event)) {
      event.preventDefault();
      ticks.tickAll(true);
      return;
    }
    if (move(place, event) || (place.row !== headerRow && press(place, event))) {
      event.preventDefault();
    }
  }

  function handleClick(event: MouseEvent<HTMLTableElement>) {
    const place = findPlace(event.target);
    if (place === null || place.row === headerRow || !(event.target instanceof Element)) {
      return;
    }
    const button = event.target.closest('button, a');
    if (place.column === 0) {
      if (event.shiftKey) {
        ticks.extend(cursor.row, place.row);
      } else {
        ticks.tick(place.row);
      }
    } else if (button instanceof HTMLButtonElement && button.dataset['rowMenu'] !== undefined) {
      openLeadMenu(place, button);
    } else if (button === null) {
      openPlace(place);
    }
  }

  function handleContextMenu(event: MouseEvent<HTMLTableElement>) {
    const place = findPlace(event.target);
    if (place === null || place.row === headerRow || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    event.preventDefault();
    const isFromKeyboard = event.button !== 2;
    const { clientX: left, clientY: top } = event;
    const cell = event.target instanceof Element ? event.target.closest('td, th') : null;
    openLeadMenu(
      place,
      isFromKeyboard && cell instanceof HTMLElement ? cell : { left, top, opener: cell },
    );
  }

  function handleCopy(event: ClipboardEvent<HTMLTableElement>) {
    const place = findPlace(event.target);
    const lead = place === null ? undefined : findLeadAt(state, place.row);
    const column = place === null ? undefined : findColumn(place);
    const hasOwnText =
      event.target instanceof HTMLTextAreaElement || document.getSelection()?.isCollapsed === false;
    if (lead !== undefined && column !== undefined && !hasOwnText) {
      event.clipboardData.setData('text/plain', readValue(lead, column));
      event.preventDefault();
    }
  }

  function showRow(index: number): ReactNode {
    const lead = findLeadAt(state, index);
    const activeColumn = cursor.row === index ? cursor.column : null;
    if (lead === undefined) {
      const isNumbered = state.matchCount === state.head.leadCount && state.view.sort === null;
      return (
        <WaitingRow
          key={index}
          index={index}
          columnCount={columnCount}
          activeColumn={activeColumn}
          isNumbered={isNumbered}
        />
      );
    }
    const hasDrafts = [...state.drafts.keys()].some((key) => key.startsWith(lead.id));
    const editor: OpenEditor | null = editing.editor?.leadId === lead.id ? editing.editor : null;
    return (
      <LeadRow
        key={index}
        lead={lead}
        index={index}
        columns={columns}
        activeColumn={activeColumn}
        signalWords={hasSignals ? describeLatestSignal(lead.latestSignal, moments) : null}
        isPicked={cursor.isPicked && activeColumn !== null}
        isSelected={isSelected(selection, lead.id)}
        canRetry={isEditable}
        editor={editor}
        drafts={hasDrafts ? state.drafts : null}
        actions={actions}
      />
    );
  }

  const shownRows = listShownRows(shown, cursor.row);
  const width = columns.reduce(
    (total, column) => total + readWidth(column),
    44 + 88 + (hasSignals ? signalWidth : 0),
  );
  return (
    <div
      ref={setScroller}
      className={classes['scroller']}
      data-panel={hasPanel ? true : undefined}
      data-empty={rowCount === 0 ? true : undefined}
    >
      <div className={classes['sheet']}>
        <table
          ref={setTable}
          role="grid"
          aria-label={name}
          aria-rowcount={rowCount + 1}
          aria-colcount={columnCount}
          aria-multiselectable
          className={classes['table']}
          style={{ minWidth: remOf(width) }}
          onKeyDown={handleKey}
          onClick={handleClick}
          onDoubleClick={(event) => {
            const place = findPlace(event.target);
            const isButton = event.target instanceof Element && event.target.closest('button');
            if (place !== null && place.row !== headerRow && isButton === null) {
              edit(place, null);
            }
          }}
          onContextMenu={handleContextMenu}
          onCopy={handleCopy}
          onBlur={keptFocus.release}
          onFocus={(event) => {
            keptFocus.follow(event);
            const place = findPlace(event.target);
            if (place !== null) {
              places.pick(place);
            }
          }}
        >
          <colgroup>
            <col style={{ width: remOf(44) }} />
            {columns.map((column) => (
              <col key={column.id} style={{ width: remOf(readWidth(column)) }} />
            ))}
            {hasSignals && <col style={{ width: remOf(signalWidth) }} />}
            <col />
          </colgroup>
          <GridHeader
            columns={columns}
            cursor={cursor}
            view={view}
            openColumnId={menu?.kind === 'column' ? menu.column.id : null}
            selectedCount={selectedCount}
            matchCount={rowCount}
            signals={
              hasSignals ? `${formatNumber(signalLeadCount)} of ${formatNumber(leadCount)}` : null
            }
            onOpenMenu={(column, trigger) => {
              onOpenMenu({ kind: 'column', column, spot: trigger });
            }}
            onSelectAll={ticks.tickAll}
          />
          <tbody ref={setRows}>
            {shownRows.flatMap((row, position) => [
              <Gap
                key={`gap-${row}`}
                rows={row - (shownRows[position - 1] ?? -1) - 1}
                columnCount={columnCount}
              />,
              showRow(row),
            ])}
            <Gap rows={rowCount - 1 - (shownRows.at(-1) ?? -1)} columnCount={columnCount} />
          </tbody>
        </table>
      </div>
    </div>
  );
}
