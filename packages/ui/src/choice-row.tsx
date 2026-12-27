import { useId } from 'react';
import { Checkbox } from './checkbox.tsx';
import type { CheckboxProps } from './checkbox.tsx';
import classes from './choice-row.module.css';
import { flag } from './flag.ts';
import { formatAmount } from './edit-amount.ts';
import type { Optional } from './optional.ts';

export type ChoiceRowProps = Omit<CheckboxProps, 'isLabelHidden'> &
  Optional<{ count: number | string }>;

export function ChoiceRow({ count, describedBy, label, ...rest }: ChoiceRowProps) {
  const id = useId();
  const descriptions = [count === undefined ? undefined : id, describedBy].filter(
    (description) => description !== undefined,
  );
  return (
    <label className={classes['root']} data-disabled={flag(rest.disabled)}>
      <Checkbox
        {...rest}
        label={label}
        isLabelHidden
        describedBy={descriptions.length === 0 ? undefined : descriptions.join(' ')}
      />
      <span className={classes['name']}>{label}</span>
      {count !== undefined && (
        <span id={id} className={classes['count']}>
          {typeof count === 'number' ? formatAmount(count) : count}
        </span>
      )}
    </label>
  );
}
