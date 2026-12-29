import type { SignalHit } from '@swift-wing/shared';
import { useEffect, useState } from 'react';
import { sendSignalCommand } from './signal-commands.ts';

export function useNewHits(hits: readonly SignalHit[]) {
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const fresh = hits.filter(({ id, isNew }) => isNew && !newIds.has(id)).map(({ id }) => id);
  if (fresh.length > 0) {
    setNewIds(new Set([...newIds, ...fresh]));
  }

  useEffect(() => {
    void sendSignalCommand({ intent: 'mark-seen' });
  }, [newIds]);

  return hits.map((hit) => (newIds.has(hit.id) ? { ...hit, isNew: true } : hit));
}
