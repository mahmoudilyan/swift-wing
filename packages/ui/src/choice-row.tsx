import { useId } from 'react';
import { Checkbox } from './checkbox.tsx';
import type { CheckboxProps } from './checkbox.tsx';
import classes from './choice-row.module.css';
import { flag } from './flag.ts';
import { formatAmount } from './edit-amount.ts';
import type { Optional } from './optional.ts';

export type ChoiceRowProps = Omit<CheckboxProps, 'describedBy' | 'isLabelHidden'> &
  Optional<{ count: number }>;

export function ChoiceRow({ count, label, ...rest }: ChoiceRowProps) {
  const id = useId();
  return (
    <label className={classes['root']} data-disabled={flag(rest.disabled)}>
      <Checkbox
        {...rest}
        label={label}
        isLabelHidden
        describedBy={count === undefined ? undefined : id}
      />
      <span className={classes['name']}>{label}</span>
      {count !== undefined && (
        <span id={id} className={classes['count']}>
          {formatAmount(count)}
        </span>
      )}
    </label>
  );
}
