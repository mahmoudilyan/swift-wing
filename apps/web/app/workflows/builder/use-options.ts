import { workflowOptionsSchema } from '@swift-wing/shared';
import type { WorkflowOptions } from '@swift-wing/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { readJson } from '../../send-command.ts';

export function useOptions(loaded: WorkflowOptions) {
  const [options, setOptions] = useState(loaded);
  const running = useRef<AbortController>(null);

  const reload = useCallback(async () => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const fresh = await readJson(
      '/workflows/options/all',
      workflowOptionsSchema,
      controller.signal,
    );
    if (fresh !== undefined && !controller.signal.aborted) {
      setOptions(fresh);
    }
  }, []);

  useEffect(() => {
    const listen = () => void reload();
    window.addEventListener('focus', listen);
    return () => {
      window.removeEventListener('focus', listen);
      running.current?.abort();
    };
  }, [reload]);

  return { options, reload };
}
