import { listHeadSchema, listUsesSchema } from '@swift-wing/shared';
import { Button, Dialog } from '@swift-wing/ui';
import { useId } from 'react';
import { Form, Link, redirect, useLocation, useNavigate, useNavigation } from 'react-router';
import { z } from 'zod';
import { loadFromApi, submitToApi } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { describeListDeletion, describeListUses } from '../../lists/describe-list.ts';
import { DialogError } from '../../settings/dialog-error.tsx';
import classes from '../../settings/dialog-parts.module.css';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import type { Route } from './+types/delete';

export const handle: PageHandle = { isOverlay: true };

const deleteFailure = 'We lost the connection. Reload the page before you try again.';

export function meta() {
  return [{ title: 'Delete list | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const path = `/lists/${encodeURIComponent(args.params.listId)}`;
  const [{ isLive, leadCount, name }, uses] = await Promise.all([
    loadFromApi(args, { path, schema: listHeadSchema }),
    loadFromApi(args, { path: `${path}/uses`, schema: listUsesSchema }),
  ]);
  return { isLive, leadCount, name, uses };
}

export async function action(args: Route.ActionArgs) {
  const { error } = await submitToApi(args, {
    failure: deleteFailure,
    method: 'DELETE',
    path: `/lists/${encodeURIComponent(args.params.listId)}`,
    schema: z.undefined(),
  });
  return error === undefined ? redirect('/lists') : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(deleteFailure, () => serverAction());
}

export default function DeleteList({ actionData, loaderData, params }: Route.ComponentProps) {
  const formId = useId();
  const navigate = useNavigate();
  const isDeleting = useNavigation().state !== 'idle';
  const address = `/lists/${params.listId}${useLocation().search}`;
  return (
    <Dialog
      isOpen
      width={480}
      startsAt="title"
      title={`Delete ${loaderData.name}?`}
      isBusy={isDeleting}
      onClose={() => void navigate(address, { preventScrollReset: true })}
      actions={
        <>
          <Button component={Link} to={address} preventScrollReset disabled={isDeleting}>
            Cancel
          </Button>
          <Button type="submit" form={formId} isDanger isBusy={isDeleting}>
            {isDeleting ? 'Deleting' : 'Delete list'}
          </Button>
        </>
      }
    >
      {[describeListDeletion(loaderData), ...describeListUses(loaderData.uses)].map((words) => (
        <p key={words} className={classes['words']}>
          {words}
        </p>
      ))}
      <Form id={formId} method="post" />
      <DialogError error={isDeleting ? undefined : actionData?.error} />
    </Dialog>
  );
}
