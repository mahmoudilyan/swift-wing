import type { WorkflowStep } from '@swift-wing/shared';

export const columnWidth = 280;
export const columnGap = 112;

export type PathLayout = {
  width: number;
  center: number;
  fork: { yes: PathLayout; no: PathLayout; yesCenter: number; noCenter: number } | null;
};

export function layOutPath(steps: readonly WorkflowStep[]): PathLayout {
  const last = steps.at(-1);
  if (last?.type !== 'if_else') {
    return { width: columnWidth, center: columnWidth / 2, fork: null };
  }
  const yes = layOutPath(last.yes);
  const no = layOutPath(last.no);
  const yesCenter = yes.center;
  const noCenter = yes.width + columnGap + no.center;
  return {
    width: yes.width + columnGap + no.width,
    center: (yesCenter + noCenter) / 2,
    fork: { yes, no, yesCenter, noCenter },
  };
}
