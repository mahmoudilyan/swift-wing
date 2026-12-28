import type { RunSummary, Usage } from '@swift-wing/shared';
import { ConfirmDialog } from '../components/confirm-dialog.tsx';
import { formatCount } from '../format-count.ts';
import { RaiseLimitDialog } from './raise-limit-dialog.tsx';
import { sendToRuns } from './send-run-command.ts';
import type { RunControls } from './use-run-controls.ts';

function countLeft(runs: readonly RunSummary[]) {
  return runs.reduce((total, { doneCount, leadCount }) => total + leadCount - doneCount, 0);
}

export function RunDialogs({ controls, usage }: { controls: RunControls; usage: Usage }) {
  const { close, onChanged, question } = controls;
  switch (question?.kind) {
    case 'end': {
      const { runs } = question;
      return (
        <ConfirmDialog
          title={runs.length === 1 ? 'End this run?' : `End these ${runs.length} runs?`}
          button={runs.length === 1 ? 'End run' : 'End runs'}
          busyButton="Ending"
          cancelButton="Keep it"
          isDanger
          onClose={close}
          onConfirm={async () => {
            const answers = await sendToRuns(
              runs.map(({ id }) => id),
              { intent: 'end' },
            );
            await onChanged();
            return answers.find(({ error }) => error !== undefined)?.error ?? null;
          }}
        >
          {`${formatCount(countLeft(runs), 'lead')} will not be looked up. An ended run can't be resumed, but you can start a new one.`}
        </ConfirmDialog>
      );
    }
    case 'repeat': {
      const { accept, count } = question;
      return (
        <ConfirmDialog
          title={
            count === 1
              ? 'This may already have been charged'
              : `${count} of these may already have been charged`
          }
          button="Try again"
          busyButton="Trying again"
          onClose={close}
          onConfirm={accept}
        >
          {count === 1
            ? 'Trying again can use credits for it a second time.'
            : 'Trying again can use credits for them a second time.'}
        </ConfirmDialog>
      );
    }
    case 'raise_limit':
      return (
        <RaiseLimitDialog
          listId={question.listId}
          runs={question.runs}
          usage={usage}
          onChanged={onChanged}
          onClose={close}
        />
      );
    case undefined:
      return null;
  }
}
