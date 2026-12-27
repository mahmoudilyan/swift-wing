import type { CSSProperties } from 'react';
import { columnWidth } from './column-width.ts';
import { flag } from './flag.ts';
import type { Optional } from './optional.ts';
import classes from './step-fork.module.css';

export type StepForkPath = { word: string } & Optional<{ count: string; isFaded: boolean }>;

export type StepForkProps = { yes: StepForkPath; no: StepForkPath } & Optional<{
  width: number;
  yesCenter: number;
  noCenter: number;
}>;

type Position = CSSProperties & { '--fork-left': string };

function placeAt(left: number, width?: number): Position {
  return {
    '--fork-left': columnWidth(left),
    ...(width === undefined ? {} : { width: columnWidth(width) }),
  };
}

function ForkPath({ path, center }: { path: StepForkPath; center: number }) {
  return (
    <>
      <span className={classes['leg']} style={placeAt(center - 1)} />
      <span className={classes['answer']} style={placeAt(center)} data-faded={flag(path.isFaded)}>
        <span className={classes['word']}>{path.word}</span>
        {path.count !== undefined && <span className={classes['count']}>{path.count}</span>}
      </span>
    </>
  );
}

export function StepFork({ yes, no, width = 672, yesCenter = 140, noCenter = 532 }: StepForkProps) {
  return (
    <div className={classes['root']} style={{ width: columnWidth(width) }}>
      <span className={classes['trunk']} style={placeAt((yesCenter + noCenter) / 2 - 1)} />
      <span className={classes['bar']} style={placeAt(yesCenter - 1, noCenter - yesCenter + 2)} />
      <ForkPath path={yes} center={yesCenter} />
      <ForkPath path={no} center={noCenter} />
    </div>
  );
}
