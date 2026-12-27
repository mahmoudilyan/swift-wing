import type { ListActivity as Activity } from '@swift-wing/shared';
import { StatusBadge } from '@swift-wing/ui';
import { describeActivity } from './describe-list.ts';

export function ListActivity({ activity }: { activity: Activity }) {
  const described = describeActivity(activity);
  return (
    described !== null && <StatusBadge status={described.status}>{described.words}</StatusBadge>
  );
}
