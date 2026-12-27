import { useSyncExternalStore } from 'react';

const query = '(pointer: fine)';

function listen(tell: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener('change', tell);
  return () => {
    media.removeEventListener('change', tell);
  };
}

export function useFinePointer() {
  return useSyncExternalStore(
    listen,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
