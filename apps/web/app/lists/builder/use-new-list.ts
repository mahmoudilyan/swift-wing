import { formatNumber } from '../../format-count.ts';
import type { ListBuilder } from '@swift-wing/shared';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import { writeSource } from '../read-source.ts';
import type { LeadSource } from '../read-source.ts';
import { keepCompleteRules } from './edit-rules.ts';
import type { createList } from './new-list.server.ts';
import { hasProblem } from './use-builder.ts';
import type { Builder } from './use-builder.ts';

function describeList({ amount, companies, rules, source, state }: Builder, requestId: string) {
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
        companyLimit: companies,
      };
}

export function useListRequest(into: ListBuilder['into'], source: LeadSource) {
  const fetcher = useFetcher<typeof createList>();
  const [requestId] = useState(() => crypto.randomUUID());
  const isSending = fetcher.state !== 'idle';
  const answer = isSending ? undefined : fetcher.data;
  return {
    isSending,
    problem: answer?.error === undefined ? undefined : { error: answer.error, code: answer.code },
    requestId,
    submit: (list: object) => {
      const search = new URLSearchParams({
        ...writeSource(source),
        ...(into === null ? {} : { into: into.id }),
      }).toString();
      void fetcher.submit(JSON.stringify(list), {
        action: `/lists/new${search === '' ? '' : `?${search}`}`,
        encType: 'application/json',
        method: 'post',
      });
    },
  };
}

export function useNewList(builder: Builder) {
  const { amount, builder: facts, source } = builder;
  const { into } = facts;
  const { isSending, problem, requestId, submit } = useListRequest(into, source);
  const addLabel = `Add ${amount === null ? 'people' : describePeople(amount)}`;

  function send() {
    const list = hasProblem(builder.problems) ? null : describeList(builder, requestId);
    if (list === null) {
      builder.showProblems();
      return;
    }
    submit(list);
  }

  const idleLabel = into === null ? 'Create list' : addLabel;
  const sendingLabel = into === null ? 'Creating list' : 'Adding people';
  return {
    addLabel: source === 'leads' ? 'Create list' : addLabel,
    isSending,
    label: isSending ? sendingLabel : idleLabel,
    problem,
    send,
    sendingLabel,
  };
}

function describePeople(amount: number) {
  return amount === 1 ? '1 person' : `${formatNumber(amount)} people`;
}

export type NewListRequest = ReturnType<typeof useNewList>;
