import type { AdPlatform, AudienceMatch, Estimate } from '@swift-wing/shared';
import { useCallback, useEffect, useState } from 'react';
import { useFetcher } from 'react-router';

const pause = 300;

type Answer = { value?: Estimate | undefined; error?: string | undefined };
type EstimateRequest = {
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

export function useEstimate({
  companyCountries = [],
  listId,
  match,
  platforms,
}: EstimateRequest): EstimateState {
  const { data, state, submit } = useFetcher<Answer>({ key: 'audience-estimate' });
  const chosen = companyCountries.length === 0 ? {} : { companyCountries };
  const wanted = listId === null ? null : JSON.stringify({ listId, match, platforms, ...chosen });
  const [asked, setAsked] = useState<string | null>(null);

  const ask = useCallback(
    (request: string) => {
      setAsked(request);
      void submit(request, {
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
