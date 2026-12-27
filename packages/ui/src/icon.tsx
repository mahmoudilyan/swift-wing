import { flag } from './flag.ts';
import { iconShapes } from './icon-shapes.tsx';
import type { IconName } from './icon-shapes.tsx';
import classes from './icon.module.css';
import type { Optional } from './optional.ts';

export type IconProps = { name: IconName } & Optional<{
  size: 12 | 14 | 16 | 20 | 24;
  label: string;
  isSpinning: boolean;
}>;

export function Icon({ name, size = 16, label, isSpinning }: IconProps) {
  const naming =
    label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label };
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      className={classes['root']}
      data-spinning={flag(isSpinning)}
      {...naming}
    >
      {iconShapes[name]}
    </svg>
  );
}
