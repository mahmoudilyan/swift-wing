import type { Lead, ListColumn } from '@swift-wing/shared';
import { useState } from 'react';
import { readValue } from '../describe-cell.ts';
import { describeAgreementEdit } from '../describe-agreement.ts';
import { useList } from '../list-context.tsx';
import { draftKey } from '../store/list-state.ts';
import type { EditEnd } from './cell-editor.tsx';
import type { CellReference, OpenEditor } from './lead-row.tsx';
import type { useGridPlaces } from './use-grid-places.ts';

const steps: Record<Exclude<EditEnd, 'stay'>, { row: number; column: number }> = {
  below: { row: 1, column: 0 },
  right: { row: 0, column: 1 },
  left: { row: 0, column: -1 },
};

export function useEditing({
  cursor,
  moveTo,
}: Pick<ReturnType<typeof useGridPlaces>, 'cursor' | 'moveTo'>) {
  const { say, state, store } = useList();
  const [editor, setEditor] = useState<OpenEditor | null>(null);

  async function save(lead: Lead, column: ListColumn, value: string) {
    const isUnsaved = state.drafts.has(draftKey(lead.id, column.id));
    if (!isUnsaved && value === readValue(lead, column)) {
      return;
    }
    const saved = await store.saveCell({ leadId: lead.id, columnId: column.id, value });
    if (saved.problem === undefined) {
      say(describeAgreementEdit({ ...saved, column, columns: state.head.columns }));
    }
  }

  return {
    editor,
    open: setEditor,
    cancel: ({ column, index, lead }: CellReference) => {
      setEditor(null);
      store.dropDraft(lead.id, column.id);
      if (index === cursor.row) {
        moveTo(cursor);
      }
    },
    save: ({ column, index, lead }: CellReference, value: string, end: EditEnd) => {
      setEditor(null);
      void save(lead, column, value);
      if (end !== 'stay') {
        const step = steps[end];
        const position = state.head.columns.findIndex(({ id }) => id === column.id) + 1;
        moveTo({ row: index + step.row, column: position + step.column });
      }
    },
    clear: (lead: Lead | undefined, column: ListColumn | undefined) => {
      if (lead === undefined || column?.kind !== 'text') {
        return false;
      }
      void save(lead, column, '');
      return true;
    },
  };
}
