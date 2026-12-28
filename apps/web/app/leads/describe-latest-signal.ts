import { describeHit } from '@swift-wing/shared';
import type { LatestSignal } from '@swift-wing/shared';
import { describeMoment } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { describeWhen, lowerFirst } from '../signals/describe-signals.ts';

const hourMs = 3_600_000;

function describeDay(at: string, moments: Moments) {
  const isRecent = moments.now.getTime() - Date.parse(at) < hourMs;
  return isRecent
    ? lowerFirst(describeWhen(at, moments))
    : lowerFirst(describeMoment(at, moments).replace(/, \d\d:\d\d$/u, ''));
}

export function describeLatestSignal(signal: LatestSignal | null, moments: Moments) {
  return signal === null
    ? ''
    : `${describeHit(signal.facts)}, ${describeDay(signal.happenedAt, moments)}`;
}
