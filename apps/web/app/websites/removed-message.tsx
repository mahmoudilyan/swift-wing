import { Notice } from '@swift-wing/ui';
import { useEffect } from 'react';
import { useTakenParameters } from '../use-taken-parameters.ts';

const names = ['removed'] as const;
const longestDomain = 253;

export function RemovedMessage({ domains }: { domains: readonly string[] }) {
  const { removed } = useTakenParameters(names);
  const isShown =
    removed !== undefined && removed.length <= longestDomain && !domains.includes(removed);

  useEffect(() => {
    if (isShown) {
      document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }
  }, [isShown]);

  return (
    isShown && (
      <Notice tone="plain" title={`${removed} is removed.`}>
        Its code can stay on the site, nothing it sends is kept. Take it off when you can.
      </Notice>
    )
  );
}
