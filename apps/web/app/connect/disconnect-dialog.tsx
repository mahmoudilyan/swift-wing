import { platformLabels } from '@swift-wing/shared';
import type { PlatformConnection } from '@swift-wing/shared';
import { Button, Dialog } from '@swift-wing/ui';
import { useFetcher } from 'react-router';
import { DialogError } from '../settings/dialog-error.tsx';
import { describeDisconnect } from './describe-accounts.ts';

type DisconnectDialogProps = {
  account: PlatformConnection;
  connectionId: string;
  onClose: () => void;
};

export function DisconnectDialog({ account, connectionId, onClose }: DisconnectDialogProps) {
  const fetcher = useFetcher<{ error?: string }>();
  const { platform } = account;
  const isDisconnecting = fetcher.state !== 'idle';
  return (
    <Dialog
      isOpen
      width={480}
      title={`Disconnect ${platformLabels[platform]}?`}
      isBusy={isDisconnecting}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose} disabled={isDisconnecting}>
            Cancel
          </Button>
          <Button
            isDanger
            isBusy={isDisconnecting}
            onClick={() => void fetcher.submit({ connectionId, platform }, { method: 'post' })}
          >
            {isDisconnecting ? 'Disconnecting' : 'Disconnect'}
          </Button>
        </>
      }
    >
      {describeDisconnect(account)}
      <DialogError error={isDisconnecting ? undefined : fetcher.data?.error} />
    </Dialog>
  );
}
