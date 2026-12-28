import { useRef } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';

export function useLeaveGuard(isChanged: boolean) {
  const isFree = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isChanged && !isFree.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useBeforeUnload((event) => {
    if (isChanged && !isFree.current) {
      event.preventDefault();
    }
  });
  return {
    blocker,
    leaveFreely: () => {
      isFree.current = true;
    },
  };
}
