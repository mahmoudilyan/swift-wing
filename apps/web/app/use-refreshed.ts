import { useEffect, useState } from 'react';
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

  useEffect(() => {
    if (pause === null) {
      return;
    }
    const controller = new AbortController();
    let isAsking = false;

    async function refresh() {
      if (isAsking || document.visibilityState === 'hidden') {
        return;
      }
      isAsking = true;
      const answer = await fetchFresh({ path, schema }, controller.signal);
      isAsking = false;
      if (answer !== undefined && !controller.signal.aborted) {
        setRefreshed({ loaded, value: answer });
      }
    }

    const ask = () => void refresh();
    const timer = setInterval(ask, pause);
    document.addEventListener('visibilitychange', ask);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [loaded, path, pause, schema]);

  return value;
}
