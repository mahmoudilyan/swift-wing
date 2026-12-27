import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { readDone } from './describe-billing-notice.ts';

export function useDone(isPageCovered: boolean) {
  const [searchParams, setSearchParams] = useSearchParams();
  const found = readDone(searchParams);
  const [done, setDone] = useState(found);
  const next = found ?? (isPageCovered ? null : done);
  if (next !== done) {
    setDone(next);
  }

  const hasParameter = searchParams.has('done');
  useEffect(() => {
    if (hasParameter) {
      setSearchParams(
        (current) => {
          const rest = new URLSearchParams(current);
          rest.delete('done');
          return rest;
        },
        { preventScrollReset: true, replace: true },
      );
    }
  }, [hasParameter, setSearchParams]);

  return next;
}
