import { Switch as MantineSwitch } from '@mantine/core';
import type { Optional } from './optional.ts';
import classes from './switch.module.css';

export type SwitchProps = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
} & Optional<{
  disabled: boolean;
  name: string;
  tabIndex: number;
  describedBy: string;
}>;

export function Switch({ label, checked, onChange, describedBy, ...rest }: SwitchProps) {
  return (
    <MantineSwitch
      {...rest}
      aria-label={label}
      aria-describedby={describedBy}
      label={<span aria-hidden="true">{checked ? 'On' : 'Off'}</span>}
      checked={checked}
      onChange={(event) => {
        onChange(event.currentTarget.checked);
      }}
      withThumbIndicator={false}
      classNames={classes}
    />
  );
}
