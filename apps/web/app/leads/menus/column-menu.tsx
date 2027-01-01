import { describeRunBar } from '@swift-wing/shared';
import type { ListColumn, RunAction } from '@swift-wing/shared';
import { Menu } from '@swift-wing/ui';
import { useNavigate } from 'react-router';
import { formatNumber } from '../../format-count.ts';
import { useWorkspaceSummary } from '../../shell/workspace-summary.tsx';
import { useList } from '../list-context.tsx';
import type { ListPage } from '../list-context.tsx';
import { describeOrder } from '../view-rules.ts';
import { AnchoredMenu } from './anchored-menu.tsx';
import type { MenuSpot } from './anchored-menu.tsx';

type ColumnMenuProps = {
  column: ListColumn;
  spot: MenuSpot;
  onFilter: (column: ListColumn) => void;
  onClose: () => void;
};

function listRunActions(
  { state: { head } }: ListPage,
  { failedCount, id }: ListColumn,
  canBuyCredits: boolean,
): RunAction[] {
  const run = head.runBar?.runs.find(({ columnId }) => columnId === id);
  if (run === undefined) {
    return [];
  }
  const { doneCount, failed, status } = run;
  const bar = describeRunBar({ runs: [run], doneCount, usage: head.usage, canBuyCredits });
  const actions = bar?.actions.filter(({ kind }) => kind !== 'retry') ?? [];
  const own = { isDisabled: false, runIds: [run.id] };
  if (status === 'running' || status === 'stopped') {
    actions.push({ ...own, kind: 'end', label: 'End run' });
  }
  if (failedCount > 0 && failed >= failedCount) {
    const label = `Retry ${formatNumber(failedCount)} failed`;
    actions.push({ ...own, kind: 'retry', label });
  }
  return actions;
}

function RunItems({ column }: { column: ListColumn }) {
  const list = useList();
  const navigate = useNavigate();
  const { canBuyCredits } = useWorkspaceSummary();
  const { addressOf, listId, runs, state } = list;
  const { isLive, leadCount, runBar } = state.head;
  const { failedCount, id, name } = column;
  const canRun = !isLive && leadCount > 0;
  const actions = listRunActions(list, column, canBuyCredits);
  return (
    <>
      <Menu.Item disabled={!canRun} onClick={() => void navigate(addressOf(`/run/${id}`))}>
        {`Run ${name}`}
      </Menu.Item>
      {actions.map((action) => (
        <Menu.Item
          key={action.kind}
          disabled={action.isDisabled || runs.isBusy(action)}
          onClick={() => {
            runs.press(action, runBar?.runs ?? [], listId);
          }}
        >
          {action.label}
        </Menu.Item>
      ))}
      {failedCount > 0 && !actions.some(({ kind }) => kind === 'retry') && (
        <Menu.Item
          disabled={!canRun}
          onClick={() => void navigate(addressOf(`/run/${id}`, { scope: 'failed' }))}
        >
          {`Retry ${formatNumber(failedCount)} failed`}
        </Menu.Item>
      )}
      <Menu.Divider />
    </>
  );
}

export function ColumnMenu({ column, spot, onFilter, onClose }: ColumnMenuProps) {
  const { ask, changeView, state } = useList();
  const { isLive } = state.head;
  const { field, key, kind, name } = column;
  const order = describeOrder(field);
  const sortBy = (direction: 'asc' | 'desc') => {
    changeView((view) => ({ ...view, sort: { key, direction } }));
  };
  return (
    <AnchoredMenu label={name} spot={spot} onClose={onClose}>
      {kind === 'waterfall' && <RunItems column={column} />}
      <Menu.Item
        onClick={() => {
          sortBy('asc');
        }}
      >
        {order.asc.action}
      </Menu.Item>
      <Menu.Item
        onClick={() => {
          sortBy('desc');
        }}
      >
        {order.desc.action}
      </Menu.Item>
      <Menu.Item
        onClick={() => {
          onFilter(column);
        }}
      >
        Filter this column
      </Menu.Item>
      <Menu.Divider />
      <Menu.Item
        disabled={isLive}
        onClick={() => {
          ask({ kind: 'rename-column', column });
        }}
      >
        Rename column
      </Menu.Item>
      <Menu.Item
        disabled={isLive}
        onClick={() => {
          ask({ kind: 'delete-column', column });
        }}
      >
        Delete column
      </Menu.Item>
    </AnchoredMenu>
  );
}
