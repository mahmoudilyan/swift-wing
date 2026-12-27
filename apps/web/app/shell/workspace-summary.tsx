import { workspaceSummarySchema } from '@swift-wing/shared';
import type { WorkspaceSummary } from '@swift-wing/shared';
import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { reloadPage } from '../reload-page.ts';
import { useRefreshed } from '../use-refreshed.ts';

const SummaryContext = createContext<WorkspaceSummary | null>(null);
const activeInterval = 5000;
const idleInterval = 60_000;

function findPause({ hasActiveRun }: WorkspaceSummary) {
  return hasActiveRun ? activeInterval : idleInterval;
}

type WorkspaceSummaryProviderProps = { loaded: WorkspaceSummary; children: ReactNode };

export function WorkspaceSummaryProvider({ loaded, children }: WorkspaceSummaryProviderProps) {
  const summary = useRefreshed({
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

  return <SummaryContext value={summary}>{children}</SummaryContext>;
}

export function useWorkspaceSummary() {
  const summary = useContext(SummaryContext);
  if (summary === null) {
    throw new Error('The workspace is known only inside the app shell');
  }
  return summary;
}
