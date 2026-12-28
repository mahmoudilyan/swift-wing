import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { LeadRange } from './store/list-state.ts';

const overscan = 8;
const serverRows = 50;

type RowWindowOptions = {
  rows: HTMLElement | null;
  scroller: HTMLElement | null;
  rowRem: number;
  rowCount: number;
};

export type RowWindow = LeadRange & { isVisible: boolean };

export function readRowHeight(rowRem: number) {
  return rowRem * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}

function readFrame(scroller: HTMLElement | null) {
  return scroller === null
    ? { top: 0, bottom: window.innerHeight }
    : scroller.getBoundingClientRect();
}

function measure({ rowCount, rowRem, rows, scroller }: RowWindowOptions) {
  if (rows === null || rows.getClientRects().length === 0) {
    return { first: 0, last: Math.min(rowCount - 1, overscan), isVisible: false };
  }
  const rowHeight = readRowHeight(rowRem);
  const frame = readFrame(scroller);
  const { top } = rows.getBoundingClientRect();
  const from = Math.floor((frame.top - top) / rowHeight) - overscan;
  const to = Math.ceil((frame.bottom - top) / rowHeight) + overscan;
  return {
    first: Math.max(0, Math.min(from, rowCount - 1)),
    last: Math.min(rowCount - 1, Math.max(to, 0)),
    isVisible: true,
  };
}

function readWindow(text: string): RowWindow {
  const [first = 0, last = 0, isVisible = 0] = text.split(' ').map(Number);
  return { first, last, isVisible: isVisible === 1 };
}

export function useRowWindow({ rows, scroller, rowRem, rowCount }: RowWindowOptions): RowWindow {
  const subscribe = useCallback(
    (tell: () => void) => {
      const target = scroller ?? document;
      const observer = new ResizeObserver(tell);
      observer.observe(scroller ?? document.documentElement);
      target.addEventListener('scroll', tell, { passive: true });
      window.addEventListener('resize', tell);
      return () => {
        observer.disconnect();
        target.removeEventListener('scroll', tell);
        window.removeEventListener('resize', tell);
      };
    },
    [scroller],
  );
  const text = useSyncExternalStore(
    subscribe,
    () => {
      const { first, isVisible, last } = measure({ rows, scroller, rowRem, rowCount });
      return `${first} ${last} ${Number(isVisible)}`;
    },
    () => `0 ${Math.min(rowCount, serverRows) - 1} 0`,
  );
  return useMemo(() => readWindow(text), [text]);
}
