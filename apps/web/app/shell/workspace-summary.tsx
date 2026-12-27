import { workspaceSummarySchema } from '@swift-wing/shared';
import type { WorkspaceSummary } from '@swift-wing/shared';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { reloadPage } from '../reload-page.ts';
import { useRefreshed } from '../use-refreshed.ts';

const SummaryContext = createContext<WorkspaceSummary | null>(null);
const RefreshContext = createContext<() => void>(() => undefined);
const activeInterval = 5000;
const idleInterval = 60_000;

function findPause({ hasActiveRun }: WorkspaceSummary) {
  return hasActiveRun ? activeInterval : idleInterval;
}

type WorkspaceSummaryProviderProps = { loaded: WorkspaceSummary; children: ReactNode };

export function WorkspaceSummaryProvider({ loaded, children }: WorkspaceSummaryProviderProps) {
  const { refresh, value: summary } = useRefreshed({
    loaded,
    path: '/workspace-summary',
    schema: workspaceSummarySchema,
    findPause,
  });
  const [firstId] = useState(loaded.id);
  const hasSwitched = summary.id !== firstId;

  useEffect(() => {
    if (hasSwitched) {
      reloadPage();
    }
  }, [hasSwitched]);

  return (
    <RefreshContext value={refresh}>
      <SummaryContext value={summary}>{children}</SummaryContext>
    </RefreshContext>
  );
}

export function useWorkspaceSummary() {
  const summary = useContext(SummaryContext);
  if (summary === null) {
    throw new Error('The workspace is known only inside the app shell');
  }
  return summary;
}

export function useCreditsAfter(change: string) {
  const refresh = useContext(RefreshContext);
  const known = useRef(change);

  useEffect(() => {
    if (known.current !== change) {
      known.current = change;
      refresh();
    }
  }, [change, refresh]);
}
