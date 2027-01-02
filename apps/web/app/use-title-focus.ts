import { useEffect, useRef } from 'react';

function focusNamedPart() {
  const part = document.getElementById(window.location.hash.slice(1));
  if (part?.hasAttribute('tabindex') !== true) {
    return false;
  }
  part.focus();
  return true;
}

export function useTitleFocus(place: string | number) {
  const previous = useRef(place);
  useEffect(() => {
    if (previous.current !== place) {
      previous.current = place;
      if (!focusNamedPart()) {
        document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
      }
    }
  }, [place]);
}
