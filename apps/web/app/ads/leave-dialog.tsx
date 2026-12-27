import { Button, Dialog } from '@swift-wing/ui';
import { useCallback } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';

type LeaveDialogProps = { base: string; isChanged: boolean; title: string };

export function LeaveDialog({ base, isChanged, title }: LeaveDialogProps) {
  const staysOn = (pathname: string) =>
    pathname === base || pathname.startsWith(`${base}/connect/`);
  const blocker = useBlocker(({ nextLocation }) => isChanged && !staysOn(nextLocation.pathname));
  useBeforeUnload(
    useCallback(
      (event) => {
        if (isChanged) {
          event.preventDefault();
        }
      },
      [isChanged],
    ),
  );
  return (
    <Dialog
      isOpen={blocker.state === 'blocked'}
      width={480}
      title={title}
      onClose={() => blocker.reset?.()}
      actions={
        <>
          <Button onClick={() => blocker.reset?.()}>Stay</Button>
          <Button variant="primary" onClick={() => blocker.proceed?.()}>
            Leave
          </Button>
        </>
      }
    >
      What you changed here is not kept.
    </Dialog>
  );
}
