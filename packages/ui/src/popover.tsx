import { Popover as MantinePopover } from '@mantine/core';
import type { ReactElement, ReactNode } from 'react';
import type { Optional } from './optional.ts';
import { PopoverContext } from './popover-context.ts';
import classes from './popover.module.css';

export type PopoverProps = { trigger: ReactElement; children: ReactNode } & Optional<{
  width: number;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}>;

export function Popover({ trigger, children, width = 240, isOpen, onOpenChange }: PopoverProps) {
  return (
    <MantinePopover
      offset={4}
      position="bottom-start"
      returnFocus
      transitionProps={{ duration: 0 }}
      trapFocus
      width={width}
      classNames={{ dropdown: classes['panel'] }}
      {...(isOpen === undefined ? {} : { opened: isOpen })}
      {...(onOpenChange === undefined ? {} : { onChange: onOpenChange })}
    >
      <MantinePopover.Target>{trigger}</MantinePopover.Target>
      <MantinePopover.Dropdown>
        <PopoverContext value>{children}</PopoverContext>
      </MantinePopover.Dropdown>
    </MantinePopover>
  );
}
