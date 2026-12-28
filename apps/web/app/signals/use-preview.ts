import { previewSignalSchema } from '@swift-wing/shared';
import type { PreviewSignal, SignalPreview } from '@swift-wing/shared';
import { useEffect, useState } from 'react';
import { sendSignalCommand } from './signal-commands.ts';

const settlePause = 300;

type Counted = {
  key: string;
  attempt: number;
  preview: SignalPreview | undefined;
  error: string | undefined;
};

export function usePreview(request: PreviewSignal | undefined) {
  const [counted, setCounted] = useState<Counted | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = request === undefined ? null : JSON.stringify(request);

  useEffect(() => {
    if (key === null) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const count = async () => {
      const wanted = previewSignalSchema.parse(JSON.parse(key));
      const { error, value } = await sendSignalCommand(
        { intent: 'preview', signal: wanted },
        signal,
      );
      if (!signal.aborted) {
        setCounted((current) => ({ key, attempt, error, preview: value ?? current?.preview }));
      }
    };
    const timer = setTimeout(() => void count(), settlePause);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [attempt, key]);

  const isCounting = key !== null && (counted?.key !== key || counted.attempt !== attempt);
  return {
    isCounting,
    error: isCounting ? undefined : counted?.error,
    preview: key === null ? undefined : counted?.preview,
    retry: () => {
      setAttempt((current) => current + 1);
    },
  };
}

export type PreviewState = ReturnType<typeof usePreview>;
