import type { Platform } from '@swift-wing/shared';
import { Button, VisuallyHidden } from '@swift-wing/ui';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useId } from 'react';
import { useWorkspaceSummary } from '../shell/workspace-summary.tsx';
import classes from './connect-button.module.css';
import { useConnectionWindow, wideScreen } from './use-connection-window.ts';

type ConnectButtonProps = {
  platform: Platform;
  returnTo: string;
  children: string;
  label?: string;
  describedBy?: string | undefined;
  isUnavailable?: boolean;
  variant?: 'default' | 'quiet';
  onWaiting?: ((isWaiting: boolean) => void) | undefined;
};

function ConnectForm({
  platform,
  returnTo,
  children,
  label,
  describedBy,
  isUnavailable = false,
  variant = 'default',
  onWaiting,
}: ConnectButtonProps) {
  const hintId = useId();
  const { button, isWaiting, open, stopWaiting, waitingWords, windowField } = useConnectionWindow(
    platform,
    returnTo,
  );
  useEffect(() => {
    onWaiting?.(isWaiting);
  }, [isWaiting, onWaiting]);
  const opensWindow = useMediaQuery(wideScreen, false) && !isUnavailable;
  const descriptions = [describedBy, opensWindow ? hintId : undefined].filter(
    (description) => description !== undefined,
  );
  return (
    <form
      method="post"
      action={`/connect/${platform}/start`}
      className={classes['root']}
      onSubmit={(event) => {
        open(event.currentTarget);
      }}
    >
      <input type="hidden" name="returnTo" value={returnTo} />
      <input ref={windowField} type="hidden" name="window" />
      {isWaiting && (
        <Button variant="quiet" onClick={stopWaiting}>
          Cancel
        </Button>
      )}
      <Button
        ref={button}
        type="submit"
        variant={variant}
        aria-label={isWaiting ? undefined : label}
        aria-describedby={descriptions.length === 0 ? undefined : descriptions.join(' ')}
        disabled={isUnavailable}
        staysFocusable
        isBusy={isWaiting}
      >
        {isWaiting ? waitingWords : children}
      </Button>
      {opensWindow && <VisuallyHidden id={hintId}>Opens a new window</VisuallyHidden>}
    </form>
  );
}

export const connectForAdmins = 'Only an admin can connect it';

export function ConnectButton(props: ConnectButtonProps) {
  const { isAdmin } = useWorkspaceSummary();
  return isAdmin || props.isUnavailable === true ? (
    <ConnectForm {...props} />
  ) : (
    <p className={classes['words']}>{connectForAdmins}</p>
  );
}
