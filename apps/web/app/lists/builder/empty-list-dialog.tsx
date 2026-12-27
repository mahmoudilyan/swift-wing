import { maximumNameLength } from '@swift-wing/shared';
import { Button, Dialog, TextField } from '@swift-wing/ui';
import { useId, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { useFetcher } from 'react-router';
import { DialogError } from '../../settings/dialog-error.tsx';
import type { createList } from './new-list.server.ts';

export function EmptyListDialog({ onClose }: { onClose: () => void }) {
  const fetcher = useFetcher<typeof createList>();
  const [requestId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const isSending = fetcher.state !== 'idle';
  const isMissing = name.trim() === '';

  function send(event: SyntheticEvent) {
    event.preventDefault();
    if (isSending) {
      return;
    }
    if (isMissing) {
      setIsChecked(true);
      field.current?.focus();
      return;
    }
    void fetcher.submit(JSON.stringify({ requestId, name }), {
      action: '/lists/new',
      encType: 'application/json',
      method: 'post',
    });
  }

  return (
    <Dialog
      isOpen
      width={480}
      title="Start with an empty list"
      note="It has the columns Name, Company and Job title."
      isBusy={isSending}
      onClose={onClose}
      actions={
        <>
          <Button disabled={isSending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" isBusy={isSending}>
            {isSending ? 'Creating list' : 'Create list'}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={send}>
        <TextField
          ref={field}
          label="List name"
          autoComplete="off"
          maxLength={maximumNameLength}
          error={isChecked && isMissing ? 'Enter a list name.' : undefined}
          value={name}
          onChange={(event) => {
            setName(event.currentTarget.value);
          }}
        />
      </form>
      <DialogError error={isSending ? undefined : fetcher.data?.error} />
    </Dialog>
  );
}
