import classes from './icon.module.css';
import { logoShapes } from './logo-shapes.tsx';
import type { LogoName } from './logo-shapes.tsx';
import type { Optional } from './optional.ts';

export type LogoProps = { name: LogoName } & Optional<{
  size: 14 | 16 | 20 | 24;
  label: string;
}>;

export function Logo({ name, size = 16, label }: LogoProps) {
  const { shape, viewBox } = logoShapes[name];
  const naming =
    label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label };
  return (
    <svg
      viewBox={viewBox}
      width={size}
      height={size}
      fill="none"
      className={classes['root']}
      {...naming}
    >
      {shape}
    </svg>
  );
}
