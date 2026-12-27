import { workspaceSummarySchema } from '@swift-wing/shared';
import type { WorkspaceSummary } from '@swift-wing/shared';
import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { reloadPage } from '../reload-page.ts';

const SummaryContext = createContext<WorkspaceSummary | null>(null);
const activeInterval = 5000;
const idleInterval = 60_000;

async function fetchSummary(signal: AbortSignal) {
  try {
    const response = await fetch('/workspace-summary', { signal });
    return workspaceSummarySchema.safeParse(await response.json()).data;
  } catch {
    return undefined;
  }
}

function useLiveSummary(loaded: WorkspaceSummary) {
  const [refreshed, setRefreshed] = useState({ loaded, summary: loaded });
  const summary = refreshed.loaded === loaded ? refreshed.summary : loaded;
  const interval = summary.hasActiveRun ? activeInterval : idleInterval;

  useEffect(() => {
    const controller = new AbortController();
    let isAsking = false;

    async function refresh() {
      if (isAsking || document.visibilityState === 'hidden') {
        return;
      }
      isAsking = true;
      const answer = await fetchSummary(controller.signal);
      isAsking = false;
      if (answer !== undefined && !controller.signal.aborted) {
        setRefreshed({ loaded, summary: answer });
      }
    }

    const ask = () => void refresh();
    const timer = setInterval(ask, interval);
    document.addEventListener('visibilitychange', ask);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [interval, loaded]);

  return summary;
}

type WorkspaceSummaryProviderProps = { loaded: WorkspaceSummary; children: ReactNode };

export function WorkspaceSummaryProvider({ loaded, children }: WorkspaceSummaryProviderProps) {
  const summary = useLiveSummary(loaded);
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
