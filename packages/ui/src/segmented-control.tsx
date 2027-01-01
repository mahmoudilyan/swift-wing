import { SegmentedControl as MantineSegmentedControl } from '@mantine/core';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';
import classes from './segmented-control.module.css';

export type SegmentedControlProps = {
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
} & Optional<{ isWide: boolean; hasOwnWidths: boolean; disabled: boolean }>;

export function SegmentedControl({
  label,
  options,
  value,
  onChange,
  isWide,
  hasOwnWidths,
  disabled = false,
}: SegmentedControlProps) {
  return (
    <MantineSegmentedControl
      aria-label={label}
      data={options.map((option) => ({ ...option }))}
      value={value}
      onChange={onChange}
      disabled={disabled}
      withItemsBorders={false}
      classNames={classes}
      data-wide={flag(isWide)}
      data-own-widths={flag(hasOwnWidths)}
    />
  );
}
