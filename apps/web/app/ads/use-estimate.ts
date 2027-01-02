import type { AdPlatform, AudienceMatch, Estimate } from '@swift-wing/shared';
import { useCallback, useEffect, useState } from 'react';
import { useFetcher } from 'react-router';

const pause = 300;

type Answer = { value?: Estimate | undefined; error?: string | undefined };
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
  const [asked, setAsked] = useState<string | null>(null);

  const ask = useCallback(
    (text: string) => {
      setAsked(text);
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
    if (wanted === null || wanted === asked) {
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

  const isCounting = wanted !== null && (wanted !== asked || state !== 'idle');
  return {
    error: isCounting ? undefined : data?.error,
    estimate: wanted === null ? undefined : data?.value,
    isCounting,
    retry: () => {
      if (wanted !== null) {
        ask(wanted);
      }
    },
  };
}
