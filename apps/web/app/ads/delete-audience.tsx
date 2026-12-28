import type { AudienceDetail } from '@swift-wing/shared';
import { Button, Dialog } from '@swift-wing/ui';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import { DialogError } from '../settings/dialog-error.tsx';
import dialogClasses from '../settings/dialog-parts.module.css';
import classes from './audience-form.module.css';
import { describeDeletion } from './describe-audience.ts';

export function DeleteAudience({ audience }: { audience: AudienceDetail }) {
  const { name, targets } = audience;
  const [isOpen, setIsOpen] = useState(false);
  const fetcher = useFetcher<{ error?: string }>();
  const isDeleting = fetcher.state !== 'idle';
  const close = () => {
    setIsOpen(false);
  };
  return (
    <div className={classes['delete']}>
      <Button
        isDanger
        onClick={() => {
          setIsOpen(true);
        }}
      >
        Delete audience
      </Button>
      <Dialog
        isOpen={isOpen}
        width={480}
        title={`Delete ${name}?`}
        isBusy={isDeleting}
        onClose={close}
        actions={
          <>
            <Button onClick={close} disabled={isDeleting}>
              Cancel
            </Button>
            <Button
              isDanger
              isBusy={isDeleting}
              onClick={() => void fetcher.submit({ intent: 'delete' }, { method: 'post' })}
            >
              {isDeleting ? 'Deleting' : 'Delete audience'}
            </Button>
          </>
        }
      >
        {describeDeletion(targets).map((words) => (
          <p key={words} className={dialogClasses['words']}>
            {words}
          </p>
        ))}
        <DialogError error={isDeleting ? undefined : fetcher.data?.error} />
      </Dialog>
    </div>
  );
}
