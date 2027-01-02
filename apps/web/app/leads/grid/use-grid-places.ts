import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useStableCallback } from '../../use-stable-callback.ts';
import { readRowHeight } from '../use-row-window.ts';
import { headerRow, keepInside } from './find-move.ts';
import type { GridSize, Place } from './find-move.ts';

export const rowRem = 2;
const headerRem = 2.25;
const stickyColumns = 2;

export type Cursor = Place & { isPicked: boolean };

function findCell(table: HTMLTableElement | null, { row, column }: Place) {
  const cells = table?.querySelector(`tr[data-row="${row}"]`)?.children;
  const cell = cells?.item(column);
  return cell instanceof HTMLElement ? cell : null;
}

function focusCell(table: HTMLTableElement | null, place: Place) {
  const cell = findCell(table, place);
  const control =
    place.row === headerRow ? cell?.querySelector<HTMLElement>('button, input') : null;
  (control ?? cell)?.focus({ preventScroll: true });
}

export function countPageRows(scroller: HTMLElement | null) {
  const rows = Math.floor(
    ((scroller?.clientHeight ?? 0) - readRowHeight(headerRem)) / readRowHeight(rowRem),
  );
  return Math.max(1, rows - 1);
}

function revealRow(scroller: HTMLElement, row: number) {
  if (row === headerRow) {
    return;
  }
  const height = readRowHeight(rowRem);
  const shownHeight = scroller.clientHeight - readRowHeight(headerRem);
  const top = row * height;
  if (top < scroller.scrollTop) {
    scroller.scrollTop = top;
  } else if (top + height > scroller.scrollTop + shownHeight) {
    scroller.scrollTop = top + height - shownHeight;
  }
}

function useShownRow({ scroller, table }: Omit<GridPlaces, 'size'>, row: number) {
  const keepShown = useStableCallback((heightBefore: number) => {
    if (scroller === null || table?.contains(document.activeElement) !== true) {
      return;
    }
    const top = row * readRowHeight(rowRem);
    const bottom = scroller.scrollTop + heightBefore - readRowHeight(headerRem);
    if (top >= scroller.scrollTop && top < bottom) {
      revealRow(scroller, row);
    }
  });
  useEffect(() => {
    if (scroller === null) {
      return;
    }
    let height = scroller.clientHeight;
    const observer = new ResizeObserver(() => {
      const before = height;
      height = scroller.clientHeight;
      if (height < before) {
        keepShown(before);
      }
    });
    observer.observe(scroller);
    return () => {
      observer.disconnect();
    };
  }, [keepShown, scroller]);
}

function revealColumn(
  scroller: HTMLElement,
  table: HTMLTableElement | null,
  { row, column }: Place,
  covered: number,
) {
  const cell = findCell(table, { row, column });
  const lastSticky = findCell(table, { row, column: stickyColumns - 1 });
  if (cell === null || lastSticky === null || column < stickyColumns) {
    return;
  }
  const stickyWidth = findCell(table, { row, column: 0 })?.offsetWidth ?? 0;
  const from = stickyWidth + lastSticky.offsetWidth;
  const shownWidth = scroller.clientWidth - covered;
  if (cell.offsetLeft < scroller.scrollLeft + from) {
    scroller.scrollLeft = cell.offsetLeft - from;
  } else if (cell.offsetLeft + cell.offsetWidth > scroller.scrollLeft + shownWidth) {
    scroller.scrollLeft = cell.offsetLeft + cell.offsetWidth - shownWidth;
  }
}

function readCovered(scroller: HTMLElement) {
  const covered = Number.parseFloat(getComputedStyle(scroller).scrollPaddingRight);
  return Number.isNaN(covered) ? 0 : covered;
}

type ShownColumn = Omit<GridPlaces, 'size'> & { column: number };

export function useShownColumn({ column, scroller, table }: ShownColumn) {
  useEffect(() => {
    if (scroller !== null) {
      revealColumn(scroller, table, { row: headerRow, column }, readCovered(scroller));
    }
  }, [column, scroller, table]);
}

type GridPlaces = {
  scroller: HTMLElement | null;
  table: HTMLTableElement | null;
  size: Omit<GridSize, 'pageRows'>;
};

export function useGridPlaces({ scroller, size, table }: GridPlaces) {
  const [cursor, setCursor] = useState<Cursor>({ row: 0, column: 0, isPicked: false });
  const limits = { ...size, pageRows: 1 };
  const shown = { ...keepInside(cursor, limits), isPicked: cursor.isPicked };
  useShownRow({ scroller, table }, shown.row);

  return {
    cursor: shown,
    pick: (place: Place) => {
      if (place.row !== cursor.row || place.column !== cursor.column || !cursor.isPicked) {
        setCursor({ ...place, isPicked: true });
      }
    },
    forget: () => {
      setCursor({ row: 0, column: 0, isPicked: false });
    },
    focusAgain: () => {
      focusCell(table, shown);
    },
    moveTo: (wanted: Place) => {
      const place = keepInside(wanted, limits);
      if (scroller !== null) {
        revealRow(scroller, place.row);
      }
      flushSync(() => {
        setCursor({ ...place, isPicked: true });
      });
      if (scroller !== null) {
        revealColumn(scroller, table, place, readCovered(scroller));
      }
      focusCell(table, place);
    },
  };
}
