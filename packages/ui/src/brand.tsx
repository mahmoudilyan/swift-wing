import classes from './brand.module.css';
import { logoShapes } from './logo-shapes.tsx';

export type BrandProps = { look: 'large' | 'compact' | 'ink' };

export function Brand({ look }: BrandProps) {
  const { shape, viewBox } = logoShapes['swiftwing-mark'];
  return (
    <span className={classes['root']} data-look={look}>
      <svg viewBox={viewBox} fill="none" className={classes['mark']} aria-hidden="true">
        {shape}
      </svg>
      <span className={classes['word']}>Swiftwing</span>
    </span>
  );
}
