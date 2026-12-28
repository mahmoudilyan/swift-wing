import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { createPoller } from './poller.ts';
import type { Poller } from './poller.ts';
import { readJson } from './send-command.ts';

type LiveOptions<Value> = {
  loaded: Value;
  address: string;
  schema: z.ZodType<Value>;
  readPause: (value: Value) => number;
};

export function useLive<Value>({ address, loaded, readPause, schema }: LiveOptions<Value>) {
  const [refreshed, setRefreshed] = useState({ loaded, value: loaded });
  const value = refreshed.loaded === loaded ? refreshed.value : loaded;
  const pause = readPause(value);
  const poller = useRef<Poller>(null);

  useEffect(() => {
    const next = createPoller({
      readPause: () => pause,
      round: async (signal) => {
        const answer = await readJson(address, schema, signal);
        if (answer === undefined || signal.aborted) {
          return false;
        }
        setRefreshed({ loaded, value: answer });
        return true;
      },
    });
    poller.current = next;
    next.start();
    return next.stop;
  }, [address, loaded, pause, schema]);

  return { value, refresh: async () => poller.current?.ask() };
}
