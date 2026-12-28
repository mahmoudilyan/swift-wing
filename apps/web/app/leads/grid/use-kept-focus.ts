import { useLayoutEffect, useRef } from 'react';
import type { FocusEvent } from 'react';

export function useKeptFocus(focusAgain: () => void) {
  const focusedCell = useRef<Element | null>(null);

  useLayoutEffect(() => {
    if (focusedCell.current?.isConnected === false) {
      focusedCell.current = null;
      focusAgain();
    }
  });

  return {
    follow: ({ target }: FocusEvent) => {
      focusedCell.current = target.closest('td, th');
    },
    release: () => {
      focusedCell.current = null;
    },
  };
}
