import { leadDetailSchema } from '@swift-wing/shared';
import type { LeadDetail } from '@swift-wing/shared';
import { useEffect, useRef, useState } from 'react';
import { readJson } from '../../send-command.ts';
import { useList } from '../list-context.tsx';
import { findLoadedLead } from '../store/list-state.ts';
import { createPoller } from '../store/poller.ts';
import { isWaiting } from './describe-lookup.ts';

const waitingPause = 1000;
const quietPause = 15_000;

export function useLeadDetail(loaded: LeadDetail) {
  const { listId, state } = useList();
  const [refreshed, setRefreshed] = useState({ loaded, detail: loaded });
  const detail = refreshed.loaded === loaded ? refreshed.detail : loaded;
  const leadId = loaded.lead.id;
  const isLeadWaiting = isWaiting(detail.lead);

  const poller = useRef<ReturnType<typeof createPoller>>(null);
  useEffect(() => {
    const next = createPoller({
      readPause: () => (isLeadWaiting ? waitingPause : quietPause),
      round: async (signal) => {
        const answer = await readJson(
          `/lists/${listId}/leads/${leadId}/detail`,
          leadDetailSchema,
          signal,
        );
        if (answer === undefined || signal.aborted) {
          return false;
        }
        setRefreshed({ loaded, detail: answer });
        return true;
      },
    });
    next.start();
    poller.current = next;
    return next.stop;
  }, [isLeadWaiting, leadId, listId, loaded]);

  const listed = JSON.stringify(findLoadedLead(state, leadId)?.lead ?? null);
  const known = useRef(listed);
  useEffect(() => {
    if (known.current !== listed) {
      known.current = listed;
      void poller.current?.ask();
    }
  }, [listed]);

  return { detail, refresh: async () => poller.current?.ask() };
}
