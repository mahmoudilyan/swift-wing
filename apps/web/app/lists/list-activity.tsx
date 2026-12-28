import type { ListActivity as Activity } from '@swift-wing/shared';
import { StatusBadge } from '@swift-wing/ui';
import { describeActivity } from './describe-list.ts';
import type { ListEntry } from './describe-list.ts';

type ListActivityProps = { activity: Activity; source: ListEntry['source'] };

export function ListActivity({ activity, source }: ListActivityProps) {
  const described = describeActivity(activity, source);
  return (
    described !== null && <StatusBadge status={described.status}>{described.words}</StatusBadge>
  );
}
