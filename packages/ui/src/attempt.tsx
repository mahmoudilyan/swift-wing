import { VisuallyHidden } from '@mantine/core';
import classes from './attempt.module.css';
import { Icon } from './icon.tsx';

const attemptWords = {
  missed: 'No match',
  matched: 'Matched',
  skipped: 'Not asked',
  asking: 'Being asked',
} as const;

export type AttemptProps = { result: keyof typeof attemptWords };

export function Attempt({ result }: AttemptProps) {
  return (
    <span className={classes['root']} data-result={result}>
      {result === 'missed' && <Icon name="cross" />}
      {result === 'matched' && <Icon name="check" />}
      <VisuallyHidden>{attemptWords[result]}</VisuallyHidden>
    </span>
  );
}
