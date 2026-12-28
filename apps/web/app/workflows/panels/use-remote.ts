import { useEffect, useState } from 'react';
import type { z } from 'zod';
import { readJson } from '../../send-command.ts';

const settlePause = 200;

type Found<Value> = { address: string; value: Value | undefined };

export function useRemote<Value>(address: string | null, schema: z.ZodType<Value>) {
  const [found, setFound] = useState<Found<Value> | null>(null);

  useEffect(() => {
    if (address === null) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void readJson(address, schema, controller.signal).then((value) => {
        if (!controller.signal.aborted) {
          setFound({ address, value });
        }
      });
    }, settlePause);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [address, schema]);

  const isSettled = address !== null && found?.address === address;
  return {
    value: found?.value,
    isLoading: address !== null && !isSettled,
    hasFailed: isSettled && found.value === undefined,
  };
}
