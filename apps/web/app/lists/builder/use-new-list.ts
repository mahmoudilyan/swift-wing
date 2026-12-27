import { formatNumber } from '../../format-count.ts';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import { keepCompleteRules } from './edit-rules.ts';
import type { createList } from './new-list.server.ts';
import { hasProblem } from './use-builder.ts';
import type { Builder } from './use-builder.ts';

function describeList({ amount, rules, source, state }: Builder, requestId: string) {
  const complete = keepCompleteRules(rules, source);
  if (complete === null) {
    return null;
  }
  const { isLive, leaveOutDoNotContact, leaveOutKnown, name } = state;
  return source === 'leads'
    ? { source: 'leads', requestId, name, rules: complete, isLive }
    : {
        source: 'people_search',
        requestId,
        name,
        rules: complete,
        leaveOutKnown,
        leaveOutDoNotContact,
        peopleCount: amount,
      };
}

export function useNewList(builder: Builder) {
  const { amount, builder: facts, source } = builder;
  const fetcher = useFetcher<typeof createList>();
  const [requestId] = useState(() => crypto.randomUUID());
  const isSending = fetcher.state !== 'idle';
  const into = facts.into;
  const addLabel = `Add ${amount === null ? 'people' : describePeople(amount)}`;
  const answer = isSending ? undefined : fetcher.data;

  function send() {
    const list = hasProblem(builder.problems) ? null : describeList(builder, requestId);
    if (list === null) {
      builder.showProblems();
      return;
    }
    const search = into === null ? '' : `?${new URLSearchParams({ into: into.id }).toString()}`;
    void fetcher.submit(JSON.stringify(list), {
      action: `/lists/new${search}`,
      encType: 'application/json',
      method: 'post',
    });
  }

  const idleLabel = into === null ? 'Create list' : addLabel;
  const sendingLabel = into === null ? 'Creating list' : 'Adding people';
  return {
    addLabel: source === 'leads' ? 'Create list' : addLabel,
    isSending,
    label: isSending ? sendingLabel : idleLabel,
    problem: answer?.error === undefined ? undefined : { error: answer.error, code: answer.code },
    send,
    sendingLabel,
  };
}

function describePeople(amount: number) {
  return amount === 1 ? '1 person' : `${formatNumber(amount)} people`;
}

export type NewListRequest = ReturnType<typeof useNewList>;
