import type { WorkflowDefinition } from '@swift-wing/shared';
import { useState } from 'react';
import { isSame } from './is-same.ts';

export type SavedDefinition = { version: number; definition: WorkflowDefinition };

type Draft = { base: SavedDefinition; definition: WorkflowDefinition };

export function useDraft(live: SavedDefinition) {
  const [own, setOwn] = useState(live);
  const [draft, setDraft] = useState<Draft | null>(null);
  const base = draft?.base ?? (own.version > live.version ? own : live);

  return {
    base,
    definition: draft?.definition ?? base.definition,
    isChanged: draft !== null,
    replace: (definition: WorkflowDefinition) => {
      setDraft(isSame(definition, base.definition) ? null : { base, definition });
    },
    keepSaved: (saved: SavedDefinition) => {
      setOwn(saved);
      setDraft((current) =>
        current === null || isSame(current.definition, saved.definition)
          ? null
          : { base: saved, definition: current.definition },
      );
    },
    discard: () => {
      setDraft(null);
    },
  };
}
