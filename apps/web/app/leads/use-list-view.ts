import { writeLeadView } from '@swift-wing/shared';
import type { LeadView } from '@swift-wing/shared';
import { useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useStableCallback } from '../use-stable-callback.ts';
import { readView } from './list-address.ts';

const panelParameters = ['column', 'scope'];

export type ChangeView = (change: (view: LeadView) => LeadView) => void;
export type SettleView = (change: (view: LeadView) => LeadView, pause: number) => void;

export function useListView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.toString();
  const view = useMemo(() => readView(new URLSearchParams(query)), [query]);

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  const changeView: ChangeView = useStableCallback((change) => {
    setSearchParams(
      (current) => [
        ...writeLeadView(change(readView(current))),
        ...[...current].filter(([name]) => panelParameters.includes(name)),
      ],
      { preventScrollReset: true, replace: true },
    );
  });
  const settleView: SettleView = (change, pause) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      changeView(change);
    }, pause);
  };
  return { view, changeView, settleView, searchParams };
}
