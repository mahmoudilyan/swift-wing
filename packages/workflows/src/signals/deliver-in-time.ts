import { hideRowValues } from '@swift-wing/database';
import type { AreaContext } from '../areas/area-activities.ts';

type Delivered =
  { status: 'none' } | { status: 'delivered'; id: string; started: number; errors: unknown[] };

const deliveringMs = 10_000;

export async function deliverInTime(
  log: AreaContext['log'],
  problem: string,
  deliverNext: (exceptIds: readonly string[]) => Promise<Delivered>,
): Promise<number> {
  const endsAt = Date.now() + deliveringMs;
  const failedIds: string[] = [];
  let started = 0;
  while (Date.now() < endsAt) {
    const delivered = await deliverNext(failedIds);
    if (delivered.status === 'none') {
      return started;
    }
    started += delivered.started;
    for (const error of delivered.errors) {
      failedIds.push(delivered.id);
      log('error', problem, { reason: hideRowValues(error) });
    }
  }
  return started;
}
