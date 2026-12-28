import { Button, Menu } from '@swift-wing/ui';
import { Link } from 'react-router';
import { formatNumber } from '../../format-count.ts';
import { useList } from '../list-context.tsx';

export function RunMenuItems() {
  const { addressOf, selectedCount, state } = useList();
  const enriched = state.head.columns.filter(({ kind }) => kind === 'waterfall');
  return enriched.map(({ failedCount, id, name }) => (
    <div key={id} role="group" aria-label={name}>
      {enriched.length > 1 && <Menu.Label aria-hidden="true">{name}</Menu.Label>}
      <Menu.Item component={Link} to={addressOf(`/run/${id}`, { scope: 'all' })}>
        Every lead
      </Menu.Item>
      {selectedCount > 0 && (
        <Menu.Item component={Link} to={addressOf(`/run/${id}`, { scope: 'selected' })}>
          {`Selected leads, ${formatNumber(selectedCount)}`}
        </Menu.Item>
      )}
      {failedCount > 0 && (
        <Menu.Item component={Link} to={addressOf(`/run/${id}`, { scope: 'failed' })}>
          {`Only the failed ones, ${formatNumber(failedCount)}`}
        </Menu.Item>
      )}
    </div>
  ));
}

export function useCanRun() {
  const { columns, isLive, leadCount } = useList().state.head;
  return !isLive && leadCount > 0 && columns.some(({ kind }) => kind === 'waterfall');
}

export function RunMenu() {
  const canRun = useCanRun();
  return (
    <Menu width={232} position="bottom-end">
      <Menu.Target>
        <Button variant="primary" icon="play" hasMenu disabled={!canRun}>
          Run enrichment
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <RunMenuItems />
      </Menu.Dropdown>
    </Menu>
  );
}
