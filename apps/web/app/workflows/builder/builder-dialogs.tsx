import { Button, Dialog } from '@swift-wing/ui';
import type { Blocker } from 'react-router';
import { ConfirmDialog } from '../../components/confirm-dialog.tsx';
import { formatCount } from '../../format-count.ts';
import { NameDialog } from '../../leads/dialogs/name-dialog.tsx';
import classes from '../../settings/dialog-parts.module.css';
import { useBuilderPage } from './builder-context.ts';

const lost = 'What you changed since the last save is lost.';

function DiscardDialog({ onClose, onDiscard }: { onClose: () => void; onDiscard: () => void }) {
  return (
    <Dialog
      isOpen
      width={480}
      title="Discard your changes?"
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Keep editing</Button>
          <Button isDanger onClick={onDiscard}>
            Discard changes
          </Button>
        </>
      }
    >
      <p className={classes['words']}>{lost}</p>
    </Dialog>
  );
}

function LoadNewVersion({ onClose }: { onClose: () => void }) {
  const { draft, notice, problems, refresh, say, setNotice } = useBuilderPage();
  return (
    <ConfirmDialog
      title="Someone else saved this workflow"
      cancelButton="Keep editing"
      button="Load the new version"
      busyButton="Loading"
      onClose={onClose}
      onConfirm={async () => {
        await refresh();
        draft.discard();
        problems.forget();
        say('');
        if (notice !== null) {
          setNotice(null);
        }
        return null;
      }}
    >
      Your changes aren&apos;t saved. Loading the new version removes them.
    </ConfirmDialog>
  );
}

function QuestionDialog() {
  const { actions, ask, draft, edits, name, open, problems, question, workflowId } =
    useBuilderPage();
  const close = () => {
    ask(null);
  };
  switch (question?.kind) {
    case undefined:
      return null;
    case 'discard':
      return (
        <DiscardDialog
          onClose={close}
          onDiscard={() => {
            close();
            if (workflowId === null) {
              void actions.remove();
              return;
            }
            draft.discard();
            problems.forget();
            open(null);
          }}
        />
      );
    case 'conflict':
      return <LoadNewVersion onClose={close} />;
    case 'delete':
      return (
        <ConfirmDialog
          isDanger
          title={`Delete ${name}?`}
          button="Delete workflow"
          busyButton="Deleting"
          onClose={close}
          onConfirm={actions.remove}
        >
          Leads on their way stop where they are. Credits already used are not returned.
        </ConfirmDialog>
      );
    case 'rename':
      return (
        <NameDialog
          title="Rename workflow"
          label="Workflow name"
          name={name}
          onClose={close}
          onSave={actions.rename}
        />
      );
    case 'remove-step': {
      const { count, stepId } = question;
      return (
        <ConfirmDialog
          isDanger
          title="Remove If / else?"
          button="Remove step"
          busyButton="Removing"
          onClose={close}
          onConfirm={() => {
            edits.removeNow(stepId);
            return Promise.resolve(null);
          }}
        >
          {`The steps under Yes stay. The ${formatCount(count, 'step')} under No ${count === 1 ? 'is' : 'are'} removed.`}
        </ConfirmDialog>
      );
    }
  }
}

export function BuilderDialogs({ blocker }: { blocker: Blocker }) {
  return (
    <>
      <QuestionDialog />
      {blocker.state === 'blocked' && (
        <DiscardDialog
          onClose={() => {
            blocker.reset();
          }}
          onDiscard={() => {
            blocker.proceed();
          }}
        />
      )}
    </>
  );
}
