import { createdSchema, listHeadSchema, maximumNameLength } from '@swift-wing/shared';
import { Button, Dialog, TextField } from '@swift-wing/ui';
import { useId, useState } from 'react';
import { Form, Link, redirect, useLocation, useNavigate, useNavigation } from 'react-router';
import { loadFromApi, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { DialogError } from '../../settings/dialog-error.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/rename';

export const handle: PageHandle = { isOverlay: true };

const renameFailure = 'We lost the connection. Try again.';

export function meta() {
  return [{ title: 'Rename list | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { name } = await loadFromApi(args, {
    path: `/lists/${encodeURIComponent(args.params.listId)}`,
    schema: listHeadSchema,
  });
  return { name };
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const { listId } = args.params;
  const { error } = await submitToApi(args, {
    failure: renameFailure,
    method: 'PATCH',
    path: `/lists/${encodeURIComponent(listId)}`,
    schema: createdSchema,
    init: writeJson({ name: form.get('name') }),
  });
  return error === undefined ? redirect(`/lists/${listId}${args.url.search}`) : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(renameFailure, () => serverAction());
}

export default function RenameList({ actionData, loaderData, params }: Route.ComponentProps) {
  const [name, setName] = useState(loaderData.name);
  const [isChecked, setIsChecked] = useState(false);
  const formId = useId();
  const navigate = useNavigate();
  const isSaving = useNavigation().state !== 'idle';
  const isMissing = name.trim() === '';
  const address = `/lists/${params.listId}${useLocation().search}`;
  return (
    <Dialog
      isOpen
      width={480}
      title="Rename list"
      isBusy={isSaving}
      onClose={() => void navigate(address, { preventScrollReset: true })}
      actions={
        <>
          <Button component={Link} to={address} preventScrollReset disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" isBusy={isSaving}>
            {isSaving ? 'Renaming' : 'Rename'}
          </Button>
        </>
      }
    >
      <Form
        id={formId}
        method="post"
        noValidate
        aria-busy={isSaving}
        onSubmit={(event) => {
          setIsChecked(true);
          if (isMissing) {
            event.preventDefault();
            event.currentTarget.querySelector('input')?.focus();
          }
        }}
      >
        <TextField
          label="List name"
          name="name"
          autoComplete="off"
          maxLength={maximumNameLength}
          error={isChecked && isMissing ? 'Enter a list name.' : undefined}
          value={name}
          onChange={(event) => {
            setName(event.currentTarget.value);
          }}
        />
      </Form>
      <DialogError error={isSaving ? undefined : actionData?.error} />
    </Dialog>
  );
}
