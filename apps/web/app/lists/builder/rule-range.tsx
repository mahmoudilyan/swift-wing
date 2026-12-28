import type { Rule } from '@swift-wing/shared';
import { AmountInput } from '@swift-wing/ui';
import classes from './rule-range.module.css';

const largestSize = 10_000_000;
const names = { from: 'Smallest size', to: 'Largest size' } as const;

type RuleRangeProps = {
  rule: Rule;
  describedBy: string | undefined;
  isInvalid: boolean;
  onChange: (bounds: Pick<Rule, 'from' | 'to'>) => void;
};

export function RuleRange({ rule, describedBy, isInvalid, onChange }: RuleRangeProps) {
  function draw(bound: 'from' | 'to', label: string) {
    return (
      <AmountInput
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={isInvalid || undefined}
        max={largestSize}
        placeholder="0"
        value={rule[bound] ?? null}
        onChange={(value) => {
          onChange({ from: rule.from, to: rule.to, [bound]: value ?? undefined });
        }}
      />
    );
  }
  return (
    <label className={classes['root']}>
      {rule.operator === 'between' && (
        <>
          {draw('from', names.from)}
          <span>to</span>
          {draw('to', names.to)}
        </>
      )}
      {rule.operator === 'over' && draw('from', 'People')}
      {rule.operator === 'under' && draw('to', 'People')}
      <span>people</span>
    </label>
  );
}
