import { Button, Dialog } from '@swift-wing/ui';
import { Form, Link, redirect, useNavigate, useNavigation } from 'react-router';
import { useId } from 'react';
import { z } from 'zod';
import { loadFromApi, submitToApi } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { DialogError } from '../../settings/dialog-error.tsx';
import classes from '../../settings/dialog-parts.module.css';
import { loadOrLeave } from '../../settings/load-or-leave.server.ts';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import { describeRemoval } from '../../websites/describe-removal.ts';
import {
  sitesRequest,
  websitesAddress,
  writeSettingsAddress,
} from '../../websites/websites-page.ts';
import type { Route } from './+types/delete-website';

export const handle: PageHandle = { isOverlay: true };

const removeFailure = 'We could not remove the website. Check your connection and try again.';

export function meta() {
  return [{ title: 'Remove website | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { isAdmin, sites } = await loadOrLeave(websitesAddress, () =>
    loadFromApi(args, sitesRequest),
  );
  const site = sites.find(({ id }) => id === args.params.siteId);
  if (!isAdmin || site === undefined) {
    throw redirect(websitesAddress);
  }
  return { domain: site.domain, signals: site.signals };
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const { error } = await submitToApi(args, {
    failure: removeFailure,
    method: 'DELETE',
    path: `/sites/${encodeURIComponent(args.params.siteId)}`,
    schema: z.undefined(),
  });
  if (error !== undefined) {
    return { error };
  }
  const removed = z.string().catch('').parse(form.get('domain'));
  return redirect(`${websitesAddress}?${new URLSearchParams({ removed }).toString()}`);
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(removeFailure, () => serverAction());
}

export default function DeleteWebsite({ actionData, loaderData, params }: Route.ComponentProps) {
  const { domain, signals } = loaderData;
  const back = writeSettingsAddress(params.siteId);
  const formId = useId();
  const navigate = useNavigate();
  const isRemoving = useNavigation().state !== 'idle';
  return (
    <Dialog
      isOpen
      width={480}
      title={`Remove ${domain}?`}
      note="Its visits are deleted with it. This can't be undone."
      isBusy={isRemoving}
      onClose={() => void navigate(back, { preventScrollReset: true })}
      actions={
        <>
          <Button component={Link} to={back} preventScrollReset disabled={isRemoving}>
            Cancel
          </Button>
          <Button type="submit" form={formId} isDanger isBusy={isRemoving}>
            {isRemoving ? 'Removing' : 'Remove website'}
          </Button>
        </>
      }
    >
      <p className={classes['words']}>{describeRemoval(signals)}</p>
      <Form id={formId} method="post" aria-busy={isRemoving}>
        <input type="hidden" name="domain" value={domain} />
      </Form>
      <DialogError error={isRemoving ? undefined : actionData?.error} />
    </Dialog>
  );
}
