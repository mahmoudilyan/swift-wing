import { useEffect, useRef } from 'react';

export function useTitleFocus(place: string | number) {
  const previous = useRef(place);
  useEffect(() => {
    if (previous.current !== place) {
      previous.current = place;
      document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }
  }, [place]);
}
