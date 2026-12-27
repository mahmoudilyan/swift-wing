import { useClerk } from '@clerk/react-router';
import { deletionSchema } from '@swift-wing/shared';
import { Brand, Button, Notice } from '@swift-wing/ui';
import { Form, redirect, useNavigation } from 'react-router';
import { z } from 'zod';
import { loadFromApi, submitToApi } from '../call-api.server.ts';
import { catchSendFailure } from '../catch-send-failure.ts';
import { formatDay } from '../format-day.ts';
import { loadOrLeave } from '../settings/load-or-leave.server.ts';
import type { Route } from './+types/workspace-deleted';
import classes from './workspace-deleted.module.css';

const restoreFailure = 'We could not restore the workspace. Check your connection and try again.';

export function meta() {
  return [{ title: 'Workspace deleted | Swiftwing' }];
}

export function loader(args: Route.LoaderArgs) {
  return loadOrLeave('/lists', () =>
    loadFromApi(args, { path: '/workspace/deletion', schema: deletionSchema }),
  );
}

export async function action(args: Route.ActionArgs) {
  const { error } = await submitToApi(args, {
    failure: restoreFailure,
    path: '/workspace/restore',
    schema: z.undefined(),
  });
  return error === undefined ? redirect('/lists?done=restored') : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(restoreFailure, () => serverAction());
}

export default function WorkspaceDeleted({ actionData, loaderData }: Route.ComponentProps) {
  const { deletedAt, isAdmin, name, purgesOn } = loaderData;
  const { signOut } = useClerk();
  const isRestoring = useNavigation().state !== 'idle';
  return (
    <main className={classes['root']}>
      <Brand look="ink" />
      <div className={classes['words']}>
        <h1 className={classes['title']}>{name} was deleted</h1>
        <p>
          It was deleted on {formatDay(deletedAt)}. You can restore it until {formatDay(purgesOn)}.
        </p>
        {!isAdmin && (
          <p className={classes['soft']}>Ask an admin of this workspace to restore it.</p>
        )}
      </div>
      {actionData !== undefined && !isRestoring && <Notice isAnnounced title={actionData.error} />}
      <div className={classes['actions']}>
        {isAdmin && (
          <Form method="post">
            <Button type="submit" variant="primary" isBusy={isRestoring}>
              {isRestoring ? 'Restoring' : 'Restore workspace'}
            </Button>
          </Form>
        )}
        <Button variant="quiet" onClick={() => void signOut({ redirectUrl: '/' })}>
          Sign out
        </Button>
      </div>
    </main>
  );
}
