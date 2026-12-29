import { platformLabels } from '@swift-wing/shared';
import type { IntegrationUse, Platform } from '@swift-wing/shared';
import { Button, Dialog } from '@swift-wing/ui';
import { useFetcher } from 'react-router';
import { DialogError } from '../settings/dialog-error.tsx';
import { describeDisconnect } from './describe-disconnect.ts';
import { integrationsAddress } from './describe-integrations.ts';

type DisconnectDialogProps = {
  platform: Platform;
  uses: readonly IntegrationUse[];
  connectionId: string;
  onClose: () => void;
};

export function DisconnectDialog({ connectionId, onClose, platform, uses }: DisconnectDialogProps) {
  const fetcher = useFetcher<{ error?: string }>();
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
            onClick={() =>
              void fetcher.submit(
                { connectionId, platform },
                { method: 'post', action: integrationsAddress },
              )
            }
          >
            {isDisconnecting ? 'Disconnecting' : 'Disconnect'}
          </Button>
        </>
      }
    >
      {describeDisconnect(platform, uses)}
      <DialogError error={isDisconnecting ? undefined : fetcher.data?.error} />
    </Dialog>
  );
}
