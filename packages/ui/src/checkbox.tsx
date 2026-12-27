import { Checkbox as MantineCheckbox } from '@mantine/core';
import classes from './checkbox.module.css';
import { flag } from './flag.ts';
import { Icon } from './icon.tsx';
import type { Optional } from './optional.ts';

export type CheckboxProps = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
} & Optional<{
  isLabelHidden: boolean;
  isMixed: boolean;
  disabled: boolean;
  isInvalid: boolean;
  name: string;
  describedBy: string;
  tabIndex: number;
}>;

type MarkProps = { indeterminate: boolean | undefined; className: string };

function CheckMark({ indeterminate, className }: MarkProps) {
  return (
    <span className={className}>
      <Icon name={indeterminate === true ? 'dash' : 'check'} size={12} />
    </span>
  );
}

export function Checkbox({
  label,
  isLabelHidden,
  checked,
  isMixed,
  isInvalid,
  onChange,
  describedBy,
  ...rest
}: CheckboxProps) {
  return (
    <MantineCheckbox
      {...rest}
      {...(isLabelHidden === true ? { 'aria-label': label } : { label })}
      aria-describedby={describedBy}
      aria-invalid={flag(isInvalid)}
      checked={checked}
      indeterminate={isMixed === true}
      onChange={(event) => {
        onChange(event.currentTarget.checked);
      }}
      icon={CheckMark}
      classNames={classes}
    />
  );
}
