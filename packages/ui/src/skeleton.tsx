import { Skeleton as MantineSkeleton } from '@mantine/core';
import classes from './skeleton.module.css';

export type SkeletonProps = { width: string; height: string };

export function Skeleton({ width, height }: SkeletonProps) {
  return <MantineSkeleton width={width} height={height} classNames={classes} aria-hidden="true" />;
}
