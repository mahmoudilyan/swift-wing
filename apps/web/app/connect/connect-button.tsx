import type { Platform } from '@swift-wing/shared';
import { Button, VisuallyHidden } from '@swift-wing/ui';
import { useMediaQuery } from '@mantine/hooks';
import { useId } from 'react';
import classes from './connect-button.module.css';
import { useConnectionWindow, wideScreen } from './use-connection-window.ts';

type ConnectButtonProps = {
  platform: Platform;
  returnTo: string;
  children: string;
  label?: string;
  describedBy?: string | undefined;
  isUnavailable?: boolean;
};

export function ConnectButton({
  platform,
  returnTo,
  children,
  label,
  describedBy,
  isUnavailable = false,
}: ConnectButtonProps) {
  const hintId = useId();
  const { button, isWaiting, open, stopWaiting, waitingWords, windowField } = useConnectionWindow(
    platform,
    returnTo,
  );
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
      <input ref={windowField} type="hidden" name="window" defaultValue="same" />
      {isWaiting && (
        <Button variant="quiet" onClick={stopWaiting}>
          Cancel
        </Button>
      )}
      <Button
        ref={button}
        type="submit"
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
