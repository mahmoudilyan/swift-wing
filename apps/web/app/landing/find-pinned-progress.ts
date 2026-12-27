type Measurement = { top: number; height: number; viewport: number };

export function findPinnedProgress({ top, height, viewport }: Measurement) {
  const travel = height - viewport;
  return travel <= 0 ? 0 : Math.min(1, Math.max(0, -top / travel));
}

export function findStop(progress: number, thresholds: readonly number[]) {
  return thresholds.filter((threshold) => progress >= threshold).length;
}
