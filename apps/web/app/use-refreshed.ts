import { useCallback, useEffect, useRef, useState } from 'react';
import type { z } from 'zod';

type Refreshing<Schema extends z.ZodType> = {
  loaded: z.output<Schema>;
  path: string;
  schema: Schema;
  findPause: (value: z.output<Schema>) => number | null;
};

async function fetchFresh<Schema extends z.ZodType>(
  { path, schema }: Pick<Refreshing<Schema>, 'path' | 'schema'>,
  signal: AbortSignal,
) {
  try {
    const response = await fetch(path, { signal });
    return schema.safeParse(await response.json()).data;
  } catch {
    return undefined;
  }
}

export function useRefreshed<Schema extends z.ZodType>({
  loaded,
  path,
  schema,
  findPause,
}: Refreshing<Schema>) {
  const [refreshed, setRefreshed] = useState({ loaded, value: loaded });
  const value = refreshed.loaded === loaded ? refreshed.value : loaded;
  const pause = findPause(value);
  const askNow = useRef<() => void>(null);
  const refresh = useCallback(() => {
    askNow.current?.();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let running: Promise<void> | null = null;

    async function load() {
      const answer = await fetchFresh({ path, schema }, signal);
      running = null;
      if (answer !== undefined && !signal.aborted) {
        setRefreshed({ loaded, value: answer });
      }
    }

    function ask() {
      if (running === null && document.visibilityState !== 'hidden') {
        running = load();
      }
    }

    askNow.current = () => {
      void Promise.resolve(running).then(() => {
        if (!signal.aborted) {
          ask();
        }
      });
    };
    if (pause === null) {
      return () => {
        controller.abort();
      };
    }
    const timer = setInterval(ask, pause);
    document.addEventListener('visibilitychange', ask);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [loaded, path, pause, schema]);

  return { value, refresh };
}
