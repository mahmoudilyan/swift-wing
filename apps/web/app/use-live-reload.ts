import { useEffect } from 'react';
import { useRevalidator } from 'react-router';

const interval = 15_000;

function canReload() {
  return document.visibilityState === 'visible' && navigator.onLine;
}

export function useLiveReload(isWaiting: boolean) {
  const { revalidate } = useRevalidator();
  useEffect(() => {
    const reload = () => {
      if (canReload()) {
        void revalidate();
      }
    };
    const timer = isWaiting ? setInterval(reload, interval) : undefined;
    document.addEventListener('visibilitychange', reload);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [isWaiting, revalidate]);
}
