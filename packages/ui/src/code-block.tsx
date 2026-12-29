import { VisuallyHidden } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { Button } from './button.tsx';
import classes from './code-block.module.css';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';

export type CodeBlockProps = { label: string; code: string | null } & Optional<{
  waitingText: string;
  onCopied: () => void;
}>;

type State = 'copied' | 'idle' | 'selected';

const copiedMs = 2000;

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function useCodeState() {
  const [state, setState] = useState<State>('idle');
  useEffect(() => {
    if (state === 'idle') {
      return;
    }
    const rest = () => {
      setState('idle');
    };
    if (state === 'copied') {
      const timer = setTimeout(rest, copiedMs);
      return () => {
        clearTimeout(timer);
      };
    }
    const look = () => {
      if (getSelection()?.isCollapsed !== false) {
        rest();
      }
    };
    document.addEventListener('selectionchange', look);
    return () => {
      document.removeEventListener('selectionchange', look);
    };
  }, [state]);
  return { state, setState };
}

export function CodeBlock({
  label,
  code,
  onCopied,
  waitingText = 'The code shows up here once there is a site.',
}: CodeBlockProps) {
  const text = useRef<HTMLElement>(null);
  const { state, setState } = useCodeState();

  function selectAll() {
    if (text.current !== null) {
      getSelection()?.selectAllChildren(text.current);
      setState('selected');
    }
  }

  async function copy(content: string) {
    if (await copyText(content)) {
      setState('copied');
      onCopied?.();
    } else {
      selectAll();
    }
  }

  return (
    <div
      role="group"
      aria-label={label}
      className={classes['root']}
      data-selected={flag(state === 'selected')}
      data-waiting={flag(code === null)}
    >
      {code === null ? (
        <p className={classes['text']}>{waitingText}</p>
      ) : (
        <pre className={classes['text']} onClick={selectAll}>
          <code ref={text} dir="ltr">
            {code}
          </code>
        </pre>
      )}
      <Button
        icon={state === 'copied' ? 'check' : 'copy'}
        disabled={code === null}
        onClick={() => {
          void copy(code ?? '');
        }}
      >
        {state === 'copied' ? 'Copied' : 'Copy'}
      </Button>
      <VisuallyHidden role="status">
        {state === 'copied' && `${label}: copied`}
        {state === 'selected' && `${label}: selected, ready to copy`}
      </VisuallyHidden>
    </div>
  );
}
