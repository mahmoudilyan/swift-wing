import type { Lead, ListColumn } from '@swift-wing/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRunControls } from '../runs/use-run-controls.ts';
import { useCreditsAfter } from '../shell/workspace-summary.tsx';
import { useMoments } from '../use-moments.ts';
import { useStableCallback } from '../use-stable-callback.ts';
import { keepNotes, noNotes, refreshNotes } from './describe-agreement.ts';
import { writeQuery } from './list-address.ts';
import type { ListDialog, ListPage, PageMessage, Say } from './list-context.tsx';
import { countSelected, noSelection } from './selection.ts';
import type { Selection } from './selection.ts';
import { createListStore } from './store/create-list-store.ts';
import { createListApi, sendListCommand } from './store/list-api.ts';
import { isChanging } from './store/list-state.ts';
import type { ListState, LoadedList } from './store/list-state.ts';
import { useListView } from './use-list-view.ts';

function useListStore(listId: string, loaded: LoadedList) {
  const [store] = useState(() => createListStore(createListApi(listId), loaded));
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  useEffect(() => {
    store.start();
    return store.stop;
  }, [store]);
  useEffect(() => {
    store.load(loaded);
  }, [loaded, store]);
  return { store, state };
}

function useSelection(query: string) {
  const [kept, setKept] = useState<{ query: string; selection: Selection }>({
    query,
    selection: noSelection,
  });
  const selection = kept.query === query ? kept.selection : noSelection;
  return {
    selection,
    select: (change: (selection: Selection) => Selection) => {
      setKept((current) => ({
        query,
        selection: change(current.query === query ? current.selection : noSelection),
      }));
    },
  };
}

function describeSpending({ head }: ListState) {
  return isChanging(head) ? 'spending' : String(head.usage.spentMicros);
}

const exportFailure: PageMessage = {
  tone: 'failed',
  title: 'The file was not made',
  text: 'Export the list again.',
};

export function useListPage(loaded: LoadedList) {
  const listId = loaded.head.id;
  const { store, state } = useListStore(listId, loaded);
  useCreditsAfter(describeSpending(state));
  const moments = useMoments(loaded.loadedAt);
  const { changeView, searchParams, settleView, view } = useListView();
  const hasExportFailed = searchParams.get('export') === 'failed';
  const [message, setMessage] = useState<PageMessage | null>(
    hasExportFailed ? exportFailure : null,
  );
  const say: Say = (next) => {
    setMessage((current) => keepNotes(current, typeof next === 'function' ? next(current) : next));
  };
  const [dialog, setDialog] = useState<ListDialog | null>(null);
  const { select, selection } = useSelection(writeQuery(state.view));
  const controls = useRunControls({
    onChanged: store.refresh,
    onProblem: (title) => {
      say({ tone: 'failed', title });
    },
  });

  useEffect(() => {
    store.changeView(view);
  }, [store, view]);

  const readNotesAgain = useStableCallback(async () => {
    const { gone, uncounted } = message?.agreement ?? noNotes;
    const leadIds = [...gone, ...uncounted].map(({ id }) => id);
    if (leadIds.length === 0) {
      return;
    }
    const fresh = await store.readLeads(leadIds);
    setMessage((current) =>
      current?.agreement === undefined
        ? current
        : { ...current, agreement: refreshNotes(current.agreement, fresh) },
    );
  });
  useEffect(() => {
    void readNotesAgain();
  }, [loaded, readNotesAgain]);

  async function retryCell(lead: Lead, column: ListColumn) {
    await controls.retry(async (acceptRepeatCharge) => [
      await sendListCommand(listId, {
        intent: 'retry-cell',
        leadId: lead.id,
        columnId: column.id,
        acceptRepeatCharge,
      }),
    ]);
  }

  const list: ListPage = {
    listId,
    store,
    state,
    moments,
    view,
    changeView,
    settleView,
    addressOf: (place, extra) => `/lists/${listId}${place}${writeQuery(view, extra)}`,
    selection,
    selectedCount: countSelected(selection, state.matchCount),
    select,
    ask: setDialog,
    message,
    say,
    runs: { ...controls, retryCell },
  };
  return {
    list,
    dialog,
    closeDialog: () => {
      setDialog(null);
    },
  };
}
