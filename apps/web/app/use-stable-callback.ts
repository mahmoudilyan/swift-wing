import { useCallback, useLayoutEffect, useRef } from 'react';

export function useStableCallback<Input extends unknown[], Result>(
  callback: (...input: Input) => Result,
) {
  const latest = useRef(callback);
  useLayoutEffect(() => {
    latest.current = callback;
  });
  return useCallback((...input: Input) => latest.current(...input), []);
}
