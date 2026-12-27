import { Popover as MantinePopover } from '@mantine/core';
import type { ReactElement, ReactNode } from 'react';
import type { Optional } from './optional.ts';
import classes from './popover.module.css';

export type PopoverProps = { trigger: ReactElement; children: ReactNode } & Optional<{
  width: number;
}>;

export function Popover({ trigger, children, width = 240 }: PopoverProps) {
  return (
    <MantinePopover
      offset={4}
      position="bottom-start"
      returnFocus
      transitionProps={{ duration: 0 }}
      trapFocus
      width={width}
      classNames={{ dropdown: classes['panel'] }}
    >
      <MantinePopover.Target>{trigger}</MantinePopover.Target>
      <MantinePopover.Dropdown>{children}</MantinePopover.Dropdown>
    </MantinePopover>
  );
}
