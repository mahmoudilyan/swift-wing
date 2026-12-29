import { isEmptyLeadView, leadPageSize, maximumLiveRows } from '@swift-wing/shared';
import type { Lead, LeadPage, LeadView, ListHead, LiveLeads } from '@swift-wing/shared';

export type Draft = { value: string; problem: string | null };
export type LeadRange = { first: number; last: number };

export type ListState = {
  head: ListHead;
  view: LeadView;
  blocks: ReadonlyMap<number, readonly Lead[]>;
  matchCount: number;
  drafts: ReadonlyMap<string, Draft>;
  isChangingView: boolean;
  hasLoadFailed: boolean;
  isOutdated: boolean;
};

export type LoadedList = { head: ListHead; page: LeadPage; view: LeadView; loadedAt: number };

const maximumBlocks = 10;

export const draftKey = (leadId: string, columnId: string) => `${leadId} ${columnId}`;

export function openList({ head, page, view }: LoadedList): ListState {
  return {
    head,
    view,
    blocks: new Map([[0, page.leads]]),
    matchCount: page.matchCount,
    drafts: new Map(),
    isChangingView: false,
    hasLoadFailed: false,
    isOutdated: false,
  };
}

export function findLeadAt({ blocks }: ListState, index: number): Lead | undefined {
  return blocks.get(Math.floor(index / leadPageSize))?.[index % leadPageSize];
}

export function findLoadedLead({ blocks }: ListState, leadId: string) {
  for (const [block, leads] of blocks) {
    const place = leads.findIndex(({ id }) => id === leadId);
    const lead = leads[place];
    if (lead !== undefined) {
      return { index: block * leadPageSize + place, lead };
    }
  }
  return undefined;
}

export function listShownIds(state: ListState, { first, last }: LeadRange) {
  const ids: string[] = [];
  for (let index = first; index <= last && ids.length < maximumLiveRows; index += 1) {
    const lead = findLeadAt(state, index);
    if (lead !== undefined) {
      ids.push(lead.id);
    }
  }
  return ids;
}

function isWhole(state: ListState, block: number) {
  const wanted = Math.min(leadPageSize, state.matchCount - block * leadPageSize);
  return (state.blocks.get(block)?.length ?? 0) >= wanted;
}

export function listMissingBlocks(state: ListState, { first, last }: LeadRange) {
  const end = Math.min(last, state.matchCount - 1);
  const missing: number[] = [];
  for (let block = Math.floor(first / leadPageSize); block * leadPageSize <= end; block += 1) {
    if (!isWhole(state, block)) {
      missing.push(block);
    }
  }
  return missing;
}

export function listShownBlocks({ matchCount }: ListState, { first, last }: LeadRange) {
  const end = Math.max(0, Math.min(last, matchCount - 1));
  const start = Math.min(first, end);
  const count = Math.floor(end / leadPageSize) - Math.floor(start / leadPageSize) + 1;
  return Array.from({ length: count }, (_, index) => Math.floor(start / leadPageSize) + index);
}

export function keepShownBlocks(state: ListState, range: LeadRange): ListState {
  const shown = new Set(listShownBlocks(state, range));
  return { ...state, blocks: new Map([...state.blocks].filter(([block]) => shown.has(block))) };
}

export function addBlock(
  state: ListState,
  { block, page, range }: { block: number; page: LeadPage; range: LeadRange },
): ListState {
  const middle = Math.floor((range.first + range.last) / 2 / leadPageSize);
  const kept = [...state.blocks, [block, page.leads] as const]
    .toSorted(([a], [b]) => Math.abs(a - middle) - Math.abs(b - middle))
    .slice(0, maximumBlocks);
  return { ...state, blocks: new Map(kept), matchCount: page.matchCount, hasLoadFailed: false };
}

const isSame = (first: unknown, second: unknown) =>
  JSON.stringify(first) === JSON.stringify(second);

export function replaceLeads(state: ListState, leads: readonly Lead[]): ListState {
  const changed = new Map(leads.map((lead) => [lead.id, lead]));
  const blocks = new Map(
    [...state.blocks].map(([block, current]) => {
      const next = current.map((lead) => {
        const fresh = changed.get(lead.id);
        return fresh === undefined || isSame(fresh, lead) ? lead : fresh;
      });
      const isChanged = next.some((lead, index) => lead !== current[index]);
      return [block, isChanged ? next : current] as const;
    }),
  );
  const hasChanges = [...blocks].some(([block, next]) => next !== state.blocks.get(block));
  return hasChanges ? { ...state, blocks } : state;
}

function takeKey<Value>(
  current: Readonly<Record<string, Value>>,
  fresh: Readonly<Record<string, Value>>,
  key: string,
): Record<string, Value> {
  const others = Object.entries(current).filter(([name]) => name !== key);
  const value = fresh[key];
  return Object.fromEntries(value === undefined ? others : [...others, [key, value]]);
}

export function replaceCell(state: ListState, fresh: Lead, columnId: string): ListState {
  const lead = findLoadedLead(state, fresh.id)?.lead;
  const key = state.head.columns.find(({ id }) => id === columnId)?.key;
  if (lead === undefined || key === undefined) {
    return state;
  }
  const values = takeKey(lead.values, fresh.values, String(key));
  const cells = takeKey(lead.cells, fresh.cells, String(key));
  return replaceLeads(state, [{ ...lead, values, cells }]);
}

export function hasGrown({ matchCount, view }: ListState, leadCount: number) {
  return isEmptyLeadView(view) && leadCount > matchCount;
}

export function applyLive(state: ListState, { leads, ...head }: LiveLeads): ListState {
  const merged = { ...state.head, ...head };
  return {
    ...replaceLeads(state, leads),
    head: isSame(merged, state.head) ? state.head : merged,
    matchCount: hasGrown(state, head.leadCount) ? head.leadCount : state.matchCount,
    isOutdated: false,
  };
}

export function changeDraft(state: ListState, key: string, draft: Draft | null): ListState {
  const drafts = new Map(state.drafts);
  if (draft === null) {
    drafts.delete(key);
  } else {
    drafts.set(key, draft);
  }
  return { ...state, drafts };
}

const activeStatuses: readonly string[] = ['starting', 'running', 'stopping', 'ending'];

export function isChanging({ build, runBar }: Pick<ListHead, 'build' | 'runBar'>) {
  return (
    build?.status === 'running' ||
    (runBar?.runs.some(({ status }) => activeStatuses.includes(status)) ?? false)
  );
}
