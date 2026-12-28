import { useEffect, useState } from 'react';

export type FocusTarget =
  | { kind: 'step'; stepId: string }
  | { kind: 'place'; key: string }
  | { kind: 'field'; name: string }
  | { kind: 'start' | 'test' };

const stops = ':is(input:not([type="hidden"]), textarea, button, select, a[href]):not(:disabled)';

function writeSelector(target: FocusTarget) {
  switch (target.kind) {
    case 'step':
      return `[data-step="${target.stepId}"]`;
    case 'start':
      return 'button[data-step="start"], [data-step="start"] button';
    case 'place':
      return `[data-place="${target.key}"] button`;
    case 'field':
      return `[data-field="${target.name}"] ${stops}`;
    case 'test':
      return '[data-opens-test]';
  }
}

export function useFocusTarget() {
  const [target, setTarget] = useState<FocusTarget | null>(null);

  useEffect(() => {
    if (target !== null) {
      Array.from(document.querySelectorAll<HTMLElement>(writeSelector(target)))
        .find((element) => element.getClientRects().length > 0)
        ?.focus();
    }
  }, [target]);

  return setTarget;
}
