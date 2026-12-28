import { deletionPreviewSchema, isSameName } from '@swift-wing/shared';
import { Button, Dialog, TextField } from '@swift-wing/ui';
import { useId, useState } from 'react';
import { Form, Link, redirect, useNavigate, useNavigation } from 'react-router';
import { z } from 'zod';
import { loadFromApi, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { describeDeletion } from '../../settings/describe-deletion.ts';
import { DialogError } from '../../settings/dialog-error.tsx';
import classes from '../../settings/dialog-parts.module.css';
import { loadOrLeave } from '../../settings/load-or-leave.server.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/delete';

export const handle: PageHandle = { isOverlay: true };

const deleteFailure = 'We lost the connection. Reload the page before you try again.';

export function meta() {
  return [{ title: 'Delete workspace | Swiftwing' }];
}

export function loader(args: Route.LoaderArgs) {
  return loadOrLeave('/settings', () =>
    loadFromApi(args, { path: '/workspace/deletion-preview', schema: deletionPreviewSchema }),
  );
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const { error } = await submitToApi(args, {
    failure: deleteFailure,
    path: '/workspace/delete',
    schema: z.undefined(),
    init: writeJson({ name: form.get('confirmation') }),
  });
  return error === undefined ? redirect('/workspace-deleted') : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(deleteFailure, () => serverAction());
}

export default function DeleteWorkspace({ actionData, loaderData }: Route.ComponentProps) {
  const { name } = loaderData;
  const { note, title, warnings } = describeDeletion(loaderData);
  const [typed, setTyped] = useState('');
  const formId = useId();
  const navigate = useNavigate();
  const isDeleting = useNavigation().state !== 'idle';
  return (
    <Dialog
      isOpen
      width={480}
      title={title}
      note={note}
      isBusy={isDeleting}
      onClose={() => void navigate('/settings', { preventScrollReset: true })}
      actions={
        <>
          <Button component={Link} to="/settings" preventScrollReset disabled={isDeleting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            isDanger
            isBusy={isDeleting}
            disabled={!isSameName(typed, name)}
          >
            {isDeleting ? 'Deleting' : 'Delete workspace'}
          </Button>
        </>
      }
    >
      {warnings.map((warning) => (
        <p key={warning} className={classes['words']}>
          {warning}
        </p>
      ))}
      <Form id={formId} method="post" aria-busy={isDeleting}>
        <TextField
          label={`Type ${name} to confirm`}
          name="confirmation"
          autoComplete="off"
          value={typed}
          onChange={(event) => {
            setTyped(event.currentTarget.value);
          }}
        />
      </Form>
      <DialogError error={isDeleting ? undefined : actionData?.error} />
    </Dialog>
  );
}
