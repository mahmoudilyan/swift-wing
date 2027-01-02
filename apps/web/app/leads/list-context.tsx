import type { Lead, LeadView, ListColumn } from '@swift-wing/shared';
import { createContext, useContext } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Moments } from '../describe-time.ts';
import type { RunControls } from '../runs/use-run-controls.ts';
import type { Selection } from './selection.ts';
import type { ListStore } from './store/create-list-store.ts';
import type { ListState } from './store/list-state.ts';
import type { ChangeView, SettleView } from './use-list-view.ts';

export type AgreementNotes = Record<'gone' | 'uncounted', readonly Lead[]>;

export type PageNotice = {
  title: string;
  text?: string | undefined;
  tone: 'failed' | 'plain';
  copy?: { words: string; text: string };
};

export type PageMessage =
  (PageNotice & { agreement?: AgreementNotes }) | { title?: never; agreement?: AgreementNotes };

export type Say = Dispatch<SetStateAction<PageMessage | null>>;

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
  say: Say;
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
