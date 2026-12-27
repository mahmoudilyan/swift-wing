import { leadDetailSchema } from '@swift-wing/shared';
import type { LeadDetail } from '@swift-wing/shared';
import { useEffect, useRef } from 'react';
import { useLive } from '../../use-live.ts';
import { useStableCallback } from '../../use-stable-callback.ts';
import { useList } from '../list-context.tsx';
import { findLoadedLead } from '../store/list-state.ts';
import { isWaiting } from './describe-lookup.ts';

const waitingPause = 1000;
const quietPause = 15_000;

export function useLeadDetail(loaded: LeadDetail) {
  const { listId, state } = useList();
  const leadId = loaded.lead.id;
  const { refresh, value: detail } = useLive({
    loaded,
    address: `/lists/${listId}/leads/${leadId}/detail`,
    schema: leadDetailSchema,
    readPause: ({ lead }) => (isWaiting(lead) ? waitingPause : quietPause),
  });

  const listed = JSON.stringify(findLoadedLead(state, leadId)?.lead ?? null);
  const known = useRef(listed);
  const ask = useStableCallback(refresh);
  useEffect(() => {
    if (known.current !== listed) {
      known.current = listed;
      void ask();
    }
  }, [ask, listed]);

  return { detail, refresh };
}
