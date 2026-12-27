import { useEffect, useState } from 'react';

const interval = 30_000;

export function useNow(loadedAt: number) {
  const [elapsed, setElapsed] = useState({ loadedAt, ms: 0 });

  useEffect(() => {
    const startedAt = performance.now();
    const timer = setInterval(() => {
      setElapsed({ loadedAt, ms: performance.now() - startedAt });
    }, interval);
    return () => {
      clearInterval(timer);
    };
  }, [loadedAt]);

  return new Date(loadedAt + (elapsed.loadedAt === loadedAt ? elapsed.ms : 0));
}
