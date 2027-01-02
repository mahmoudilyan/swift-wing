import { leadPageSize, maximumLiveRows } from '@swift-wing/shared';
import type { EditedLead, Lead, LeadView } from '@swift-wing/shared';
import { isSameView } from '../list-address.ts';
import type { CellEdit, ListApi } from './list-api.ts';
import {
  addBlock,
  applyLive,
  changeDraft,
  draftKey,
  findLeadAt,
  findLoadedLead,
  isChanging,
  hasGrown,
  keepShownBlocks,
  listMissingBlocks,
  listShownBlocks,
  listShownIds,
  openList,
  replaceCell,
  replaceLeads,
} from './list-state.ts';
import type { LeadRange, ListState, LoadedList } from './list-state.ts';
import { createPoller } from '../../poller.ts';

type SavedCell = (EditedLead & { problem?: never }) | { problem: string };
export type ListStore = ReturnType<typeof createListStore>;

const activePause = 1000;
const quietPause = 15_000;
const failuresToTell = 3;
const settlePause = 50;
export const saveFailure = 'The change was not saved. Try again.';

export function createListStore(api: ListApi, loaded: LoadedList) {
  let state = openList(loaded);
  let source = loaded;
  let range: LeadRange = { first: 0, last: 0 };
  let savedCount = 0;
  let freshCount = loaded.head.leadCount;
  let loading: { controller: AbortController; view: LeadView } | null = null;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const lastSaves = new Map<string, ReturnType<ListApi['saveCell']>>();

  function set(next: ListState) {
    if (next !== state) {
      state = next;
      for (const listener of listeners) {
        listener();
      }
    }
  }

  const poller = createPoller({
    readPause: () => (isChanging(state.head) ? activePause : quietPause),
    onFailures: (count) => {
      if (count >= failuresToTell) {
        set({ ...state, isOutdated: true });
      }
    },
    round: async (signal) => {
      const savedBefore = savedCount;
      const answer = await api.loadLive(listShownIds(state, range), signal);
      if (answer === undefined || signal.aborted) {
        return false;
      }
      const leads = savedBefore === savedCount ? answer.leads : [];
      const isGrown = hasGrown(state, answer.leadCount);
      set(applyLive(state, { ...answer, leads }));
      if (isGrown) {
        freshCount = answer.leadCount;
      }
      loadChanged();
      return true;
    },
  });

  function openView(view: LeadView): ListState {
    return isSameView(view, state.view) ? state : { ...state, view, blocks: new Map() };
  }

  async function loadBlock(block: number, view: LeadView, signal: AbortSignal): Promise<boolean> {
    const savedBefore = savedCount;
    const page = await api.loadRows(
      { view, offset: block * leadPageSize, limit: leadPageSize },
      signal,
    );
    if (signal.aborted) {
      return false;
    }
    if (page === undefined) {
      set({ ...state, hasLoadFailed: true });
      return false;
    }
    if (savedBefore !== savedCount) {
      return loadBlock(block, view, signal);
    }
    const isNewView = !isSameView(view, state.view);
    const shown = isNewView ? { first: 0, last: 0 } : range;
    set(addBlock(openView(view), { block, page, range: shown }));
    return true;
  }

  function listWantedBlocks(view: LeadView, isChanged: boolean) {
    if (!isSameView(view, state.view)) {
      return [0];
    }
    return isChanged ? listShownBlocks(state, range) : listMissingBlocks(state, range);
  }

  async function loadNow(view: LeadView, isChanged = false) {
    loading?.controller.abort();
    const controller = new AbortController();
    loading = { controller, view };
    const { signal } = controller;
    const blocks = listWantedBlocks(view, isChanged);
    let isGoingWell = true;
    for (const block of blocks) {
      isGoingWell = isGoingWell && (await loadBlock(block, view, signal));
    }
    if (signal.aborted) {
      return;
    }
    loading = null;
    if (state.isChangingView) {
      set({ ...state, isChangingView: false });
    }
    if (isGoingWell && listMissingBlocks(state, range).some((block) => !blocks.includes(block))) {
      await loadNow(view);
    }
  }

  function loadChanged() {
    const { leadCount } = state.head;
    if (freshCount === leadCount || loading !== null || state.hasLoadFailed) {
      loadMissing();
      return;
    }
    freshCount = leadCount;
    set(keepShownBlocks(state, range));
    void loadNow(state.view, true);
  }

  function loadMissing() {
    clearTimeout(settling);
    const isBusy = loading !== null && !isSameView(loading.view, state.view);
    if (!isBusy && !state.hasLoadFailed && listMissingBlocks(state, range).length > 0) {
      settling = setTimeout(() => void loadNow(state.view), settlePause);
    }
  }

  async function sendInOrder(edit: CellEdit) {
    const key = draftKey(edit.leadId, edit.columnId);
    const before = lastSaves.get(key);
    const save = before === undefined ? api.saveCell(edit) : before.then(() => api.saveCell(edit));
    lastSaves.set(key, save);
    const answer = await save;
    if (lastSaves.get(key) === save) {
      lastSaves.delete(key);
    }
    return answer;
  }

  async function saveCell(edit: CellEdit): Promise<SavedCell> {
    const key = draftKey(edit.leadId, edit.columnId);
    const draft = { value: edit.value, problem: null };
    set(changeDraft(state, key, draft));
    const savedBefore = savedCount;
    const answer = await sendInOrder(edit);
    const isLatest = state.drafts.get(key) === draft;
    if (answer.value === undefined) {
      const problem = answer.code === 'not_a_date' ? answer.error : saveFailure;
      if (isLatest) {
        set(changeDraft(state, key, { ...draft, problem }));
      }
      return { problem };
    }
    const { value } = answer;
    const isNewest = savedBefore === savedCount;
    savedCount += 1;
    const saved = isNewest
      ? replaceLeads(state, [value.lead])
      : replaceCell(state, value.lead, edit.columnId);
    set(isLatest ? changeDraft(saved, key, null) : saved);
    return { ...value, lead: findLoadedLead(state, edit.leadId)?.lead ?? value.lead };
  }

  async function listLeadIds({ first, last }: LeadRange) {
    const ids: string[] = [];
    for (let index = first; index <= last;) {
      const lead = findLeadAt(state, index);
      if (lead !== undefined) {
        ids.push(lead.id);
        index += 1;
        continue;
      }
      const limit = Math.min(leadPageSize, last - index + 1);
      const { signal } = new AbortController();
      const page = await api.loadRows({ view: state.view, offset: index, limit }, signal);
      ids.push(...(page?.leads ?? []).map(({ id }) => id));
      index += limit;
    }
    return ids;
  }

  async function readLeads(leadIds: readonly string[]) {
    const leads: Lead[] = [];
    const goneIds: string[] = [];
    for (let start = 0; start < leadIds.length; start += maximumLiveRows) {
      const { signal } = new AbortController();
      const asked = leadIds.slice(start, start + maximumLiveRows);
      const answer = await api.loadLive(asked, signal);
      if (answer !== undefined) {
        const found = new Set(answer.leads.map(({ id }) => id));
        leads.push(...answer.leads);
        goneIds.push(...asked.filter((id) => !found.has(id)));
      }
    }
    return { leads, goneIds };
  }

  return {
    readLeads,
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: poller.start,
    stop: () => {
      poller.stop();
      loading?.controller.abort();
      loading = null;
      clearTimeout(settling);
    },
    refresh: poller.ask,
    load: (next: LoadedList) => {
      if (next !== source) {
        source = next;
        freshCount = next.head.leadCount;
        loading?.controller.abort();
        loading = null;
        set({ ...openList(next), drafts: state.drafts });
        loadMissing();
      }
    },
    show: (next: LeadRange) => {
      range = next;
      loadMissing();
    },
    changeView: (view: LeadView) => {
      const wanted = loading?.view ?? state.view;
      if (!isSameView(view, wanted)) {
        set({ ...state, isChangingView: true, hasLoadFailed: false });
        clearTimeout(settling);
        void loadNow(view);
      }
    },
    retryLoading: (view: LeadView) => {
      set({ ...state, hasLoadFailed: false });
      void loadNow(view);
    },
    saveCell,
    dropDraft: (leadId: string, columnId: string) => {
      set(changeDraft(state, draftKey(leadId, columnId), null));
    },
    listLeadIds,
  };
}
