import { Text, VisuallyHidden } from '@swift-wing/ui';
import type { RuleProblem } from './rule-parts.tsx';

export function RuleMessage({ id, problem }: { id: string; problem: RuleProblem | undefined }) {
  if (problem === undefined) {
    return null;
  }
  const { isShown, message } = problem;
  const words = (
    <Text id={id} look="dense-note" tone="failed">
      {message}
    </Text>
  );
  return isShown ? words : <VisuallyHidden>{words}</VisuallyHidden>;
}
