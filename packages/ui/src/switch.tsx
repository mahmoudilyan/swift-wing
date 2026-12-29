import { Switch as MantineSwitch } from '@mantine/core';
import { Icon } from './icon.tsx';
import type { Optional } from './optional.ts';
import classes from './switch.module.css';

export type SwitchProps = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
} & Optional<{
  disabled: boolean;
  isBusy: boolean;
  name: string;
  tabIndex: number;
  describedBy: string;
}>;

export function Switch({
  label,
  checked,
  onChange,
  describedBy,
  isBusy = false,
  ...rest
}: SwitchProps) {
  return (
    <MantineSwitch
      {...rest}
      aria-label={label}
      aria-busy={isBusy}
      aria-describedby={describedBy}
      label={<span aria-hidden="true">{checked ? 'On' : 'Off'}</span>}
      checked={checked}
      onChange={(event) => {
        if (!isBusy) {
          onChange(event.currentTarget.checked);
        }
      }}
      withThumbIndicator={false}
      thumbIcon={isBusy ? <Icon name="running" size={12} isSpinning /> : undefined}
      classNames={classes}
    />
  );
}
