import type { RunAction, RunActionKind, RunSummary } from '@swift-wing/shared';
import { Button } from '@swift-wing/ui';
import type { IconName } from '@swift-wing/ui';
import { Link } from 'react-router';
import type { RunControls } from './use-run-controls.ts';

const icons: Partial<Record<RunActionKind, IconName>> = {
  pause: 'pause',
  resume: 'play',
  retry: 'retry',
};

type RunActionButtonProps = {
  action: RunAction;
  controls: RunControls;
  listId: string;
  runs: readonly RunSummary[];
};

export function RunActionButton({ action, controls, listId, runs }: RunActionButtonProps) {
  const { isDisabled, kind, label } = action;
  if (kind === 'buy_credits') {
    return (
      <Button component={Link} to="/settings/plan/buy">
        {label}
      </Button>
    );
  }
  return (
    <Button
      icon={icons[kind]}
      disabled={isDisabled || controls.isBusy(action)}
      onClick={() => {
        controls.press(action, runs, listId);
      }}
    >
      {label}
    </Button>
  );
}
