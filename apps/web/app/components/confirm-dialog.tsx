import { Button, Dialog } from '@swift-wing/ui';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { DialogError } from '../settings/dialog-error.tsx';
import classes from '../settings/dialog-parts.module.css';

type ConfirmDialogProps = {
  title: string;
  children: ReactNode;
  button: string;
  busyButton: string;
  cancelButton?: string;
  isDanger?: boolean;
  onConfirm: () => Promise<string | null>;
  onClose: () => void;
};

export function ConfirmDialog({
  title,
  children,
  button,
  busyButton,
  cancelButton = 'Cancel',
  isDanger = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function confirm() {
    setIsBusy(true);
    setProblem(null);
    const answer = await onConfirm();
    if (answer === null) {
      onClose();
      return;
    }
    setProblem(answer);
    setIsBusy(false);
  }

  return (
    <Dialog
      isOpen
      width={480}
      title={title}
      isBusy={isBusy}
      onClose={onClose}
      actions={
        <>
          <Button disabled={isBusy} onClick={onClose}>
            {cancelButton}
          </Button>
          <Button isDanger={isDanger} isBusy={isBusy} onClick={() => void confirm()}>
            {isBusy ? busyButton : button}
          </Button>
        </>
      }
    >
      <p className={classes['words']}>{children}</p>
      <DialogError error={problem ?? undefined} />
    </Dialog>
  );
}
