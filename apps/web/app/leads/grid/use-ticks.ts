import { useRef } from 'react';
import { useList } from '../list-context.tsx';
import { isSelected, noSelection, selectView, setSelected } from '../selection.ts';
import { findLeadAt } from '../store/list-state.ts';

export function useTicks() {
  const { say, select, selection, state, store } = useList();
  const anchor = useRef<number | null>(null);

  async function tickRange(from: number, to: number) {
    const range = { first: Math.max(0, Math.min(from, to)), last: Math.max(from, to) };
    const leadIds = await store.listLeadIds(range);
    if (leadIds.length < range.last - range.first + 1) {
      say({ tone: 'failed', title: 'Some leads were not selected', text: 'Try again.' });
    }
    select((current) => setSelected(current, leadIds, true));
  }

  return {
    tick: (row: number) => {
      const lead = findLeadAt(state, row);
      anchor.current = row;
      if (lead !== undefined) {
        select((current) => setSelected(current, [lead.id], !isSelected(selection, lead.id)));
      }
    },
    extend: (from: number, to: number) => {
      anchor.current ??= from;
      void tickRange(anchor.current, to);
    },
    release: () => {
      anchor.current = null;
    },
    tickAll: (isChosen: boolean) => {
      anchor.current = null;
      select(() => (isChosen ? selectView(state.view) : noSelection));
    },
  };
}
