import type { AdPlatform, AudienceMatch, Estimate } from '@swift-wing/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFetcher } from 'react-router';

const pause = 300;

type Answer = { value?: Estimate | undefined; error?: string | undefined };
type Asked = { earlier: Answer | undefined; text: string };
type EstimateRequest = {
  audienceId?: string | undefined;
  companyCountries?: readonly string[] | undefined;
  listId: string | null;
  match: AudienceMatch;
  platforms: readonly AdPlatform[];
};

export type EstimateState = {
  error: string | undefined;
  estimate: Estimate | undefined;
  hasAnswer: boolean;
  isCounting: boolean;
  retry: () => void;
};

function writeRequest(request: EstimateRequest) {
  const { audienceId, companyCountries = [], listId, match, platforms } = request;
  const chosen = companyCountries.length === 0 ? {} : { companyCountries };
  return listId === null && audienceId === undefined
    ? null
    : JSON.stringify({ audienceId, listId, match, platforms, ...chosen });
}

export function useEstimate(request: EstimateRequest): EstimateState {
  const { data, state, submit } = useFetcher<Answer>({ key: 'audience-estimate' });
  const wanted = writeRequest(request);
  const [asked, setAsked] = useState<Asked | null>(null);
  const newest = useRef(data);
  useEffect(() => {
    newest.current = data;
  }, [data]);

  const ask = useCallback(
    (text: string) => {
      setAsked({ text, earlier: newest.current });
      void submit(text, {
        action: '/ads/estimate',
        defaultShouldRevalidate: false,
        encType: 'application/json',
        method: 'post',
      });
    },
    [submit],
  );

  useEffect(() => {
    if (wanted === null || wanted === asked?.text) {
      return;
    }
    const timer = setTimeout(
      () => {
        ask(wanted);
      },
      asked === null ? 0 : pause,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [ask, asked, wanted]);

  const isAnswered = wanted === asked?.text && data !== asked.earlier && state === 'idle';
  const isCounting = wanted !== null && !isAnswered;
  return {
    error: isCounting ? undefined : data?.error,
    estimate: wanted === null ? undefined : data?.value,
    hasAnswer: data !== undefined,
    isCounting,
    retry: () => {
      if (wanted !== null) {
        ask(wanted);
      }
    },
  };
}
