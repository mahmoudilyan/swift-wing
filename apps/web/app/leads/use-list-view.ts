import { writeLeadView } from '@swift-wing/shared';
import type { LeadView } from '@swift-wing/shared';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { readView } from './list-address.ts';

const panelParameters = ['column', 'scope'];

export type ChangeView = (change: (view: LeadView) => LeadView) => void;

export function useListView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.toString();
  const view = useMemo(() => readView(new URLSearchParams(query)), [query]);

  const changeView: ChangeView = (change) => {
    setSearchParams(
      (current) => [
        ...writeLeadView(change(readView(current))),
        ...[...current].filter(([name]) => panelParameters.includes(name)),
      ],
      { preventScrollReset: true, replace: true },
    );
  };
  return { view, changeView, searchParams };
}
