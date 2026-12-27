import type { LeadSelection, LeadView } from '@swift-wing/shared';

export type Selection =
  | { kind: 'rows'; rowIds: ReadonlySet<string> }
  | { kind: 'view'; view: LeadView; exceptRowIds: ReadonlySet<string> };

export const noSelection: Selection = { kind: 'rows', rowIds: new Set() };

export function selectView(view: LeadView): Selection {
  return { kind: 'view', view, exceptRowIds: new Set() };
}

export function isSelected(selection: Selection, leadId: string) {
  return selection.kind === 'rows'
    ? selection.rowIds.has(leadId)
    : !selection.exceptRowIds.has(leadId);
}

function change(ids: ReadonlySet<string>, changed: readonly string[], isAdded: boolean) {
  if (isAdded) {
    return new Set([...ids, ...changed]);
  }
  const removed = new Set(changed);
  return new Set([...ids].filter((id) => !removed.has(id)));
}

export function setSelected(
  selection: Selection,
  leadIds: readonly string[],
  isChosen: boolean,
): Selection {
  return selection.kind === 'rows'
    ? { ...selection, rowIds: change(selection.rowIds, leadIds, isChosen) }
    : { ...selection, exceptRowIds: change(selection.exceptRowIds, leadIds, !isChosen) };
}

export function countSelected(selection: Selection, matchCount: number) {
  return selection.kind === 'rows'
    ? selection.rowIds.size
    : Math.max(0, matchCount - selection.exceptRowIds.size);
}

export function writeSelection(selection: Selection): LeadSelection {
  return selection.kind === 'rows'
    ? { kind: 'rows', rowIds: [...selection.rowIds] }
    : { kind: 'view', view: selection.view, exceptRowIds: [...selection.exceptRowIds] };
}
