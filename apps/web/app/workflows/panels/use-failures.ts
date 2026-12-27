import { workflowFailuresSchema } from '@swift-wing/shared';
import type { WorkflowFailures } from '@swift-wing/shared';
import { useEffect, useState } from 'react';
import { readJson } from '../../send-command.ts';

type Loaded = { pages: readonly WorkflowFailures[]; hasFailed: boolean };

const nothing: Loaded = { pages: [], hasFailed: false };

export function useFailures(workflowId: string, stepId: string) {
  const [page, setPage] = useState(1);
  const [{ hasFailed, pages }, setLoaded] = useState(nothing);

  useEffect(() => {
    const controller = new AbortController();
    const address = `/workflows/${workflowId}/failures/${stepId}?page=${page}`;
    void readJson(address, workflowFailuresSchema, controller.signal).then((loaded) => {
      if (!controller.signal.aborted) {
        setLoaded((current) =>
          loaded === undefined
            ? { ...current, hasFailed: true }
            : { pages: [...current.pages.slice(0, page - 1), loaded], hasFailed: false },
        );
      }
    });
    return () => {
      controller.abort();
    };
  }, [page, stepId, workflowId]);

  const seen = new Set<string>();
  const leads = pages
    .flatMap((loaded) => loaded.leads)
    .filter(({ enrollmentId }) => !seen.has(enrollmentId) && seen.add(enrollmentId));
  return {
    first: pages[0],
    leads,
    hasFailed,
    isLoading: !hasFailed && pages.length < page,
    showMore: () => {
      setPage(pages.length + 1);
    },
  };
}
