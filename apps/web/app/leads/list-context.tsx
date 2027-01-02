import type { Lead, LeadView, ListColumn } from '@swift-wing/shared';
import { createContext, useContext } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Moments } from '../describe-time.ts';
import type { RunControls } from '../runs/use-run-controls.ts';
import type { Selection } from './selection.ts';
import type { ListStore } from './store/create-list-store.ts';
import type { ListState } from './store/list-state.ts';
import type { ChangeView, SettleView } from './use-list-view.ts';

export type PageMessage = {
  title: string;
  text?: string;
  tone: 'failed' | 'plain';
  copy?: { words: string; text: string };
  withoutDate?: readonly Lead[];
  uncountedLeadId?: string;
};

export type ListDialog =
  | { kind: 'filter' | 'sort' }
  | { kind: 'rename-column' | 'delete-column'; column: ListColumn }
  | { kind: 'delete-leads' | 'do-not-contact'; leads: readonly Lead[] | null };

type ListRuns = RunControls & {
  retryCell: (lead: Lead, column: ListColumn) => Promise<void>;
};

export type ListPage = {
  listId: string;
  store: ListStore;
  state: ListState;
  moments: Moments;
  view: LeadView;
  changeView: ChangeView;
  settleView: SettleView;
  addressOf: (place: string, extra?: Readonly<Record<string, string>>) => string;
  selection: Selection;
  selectedCount: number;
  select: (change: (selection: Selection) => Selection) => void;
  ask: (dialog: ListDialog) => void;
  message: PageMessage | null;
  say: Dispatch<SetStateAction<PageMessage | null>>;
  runs: ListRuns;
};

const ListContext = createContext<ListPage | null>(null);

export const ListProvider = ListContext;

export function useList() {
  const list = useContext(ListContext);
  if (list === null) {
    throw new Error('The list is known only on its page');
  }
  return list;
}
