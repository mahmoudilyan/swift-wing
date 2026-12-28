import { Button, VisuallyHidden } from '@swift-wing/ui';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

type CopyButtonProps = { children: ReactNode; text: string };
type State = 'copied' | 'failed' | 'idle';

const shownMs = 4000;
const looks = {
  copied: { label: 'Copied', words: 'Copied.' },
  failed: { label: 'Not copied', words: 'Your browser did not let us copy.' },
} as const;

export function CopyButton({ children, text }: CopyButtonProps) {
  const [state, setState] = useState<State>('idle');

  useEffect(() => {
    if (state === 'idle') {
      return;
    }
    const timer = setTimeout(() => {
      setState('idle');
    }, shownMs);
    return () => {
      clearTimeout(timer);
    };
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <>
      <Button
        variant="quiet"
        icon={state === 'copied' ? 'check' : 'copy'}
        onClick={() => {
          void copy();
        }}
      >
        {state === 'idle' ? children : looks[state].label}
      </Button>
      <VisuallyHidden role="status">{state !== 'idle' && looks[state].words}</VisuallyHidden>
    </>
  );
}
