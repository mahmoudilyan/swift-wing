import {
  audienceDetailSchema,
  audienceInputSchema,
  audienceOptionsSchema,
} from '@swift-wing/shared';
import { CrumbLink, Page, PageBar } from '@swift-wing/ui';
import { useState } from 'react';
import { data, Link, Outlet, redirect } from 'react-router';
import { z } from 'zod';
import { listKeptPlatforms, readDraft } from '../../ads/audience-draft.ts';
import { FixedList } from '../../ads/audience-fields.tsx';
import { AudienceFormPage, FixedListName } from '../../ads/audience-form.tsx';
import { requireAudienceId } from '../../ads/audience-id.server.ts';
import { DeleteAudience } from '../../ads/delete-audience.tsx';
import { FormNote } from '../../ads/form-part.tsx';
import { LeaveDialog } from '../../ads/leave-dialog.tsx';
import { readSentAudience } from '../../ads/read-sent-audience.server.ts';
import { useAudienceForm } from '../../ads/use-audience-form.ts';
import { loadFromApi, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { ConnectMessages } from '../../connect/connect-messages.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/settings';

export const handle: PageHandle = { hidesPhoneTabs: true };

const saveFailure = 'We could not save the audience. Check your connection and try again.';
const deleteFailure = 'We could not delete the audience. Check your connection and try again.';

export function meta() {
  return [{ title: 'Audience settings | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const audienceId = requireAudienceId(args.params.audienceId);
  const [audience, options] = await Promise.all([
    loadFromApi(args, { path: `/audiences/${audienceId}`, schema: audienceDetailSchema }),
    loadFromApi(args, { path: '/audiences/options', schema: audienceOptionsSchema }),
  ]);
  if (audience.isDeleted) {
    throw redirect(`/ads/${audienceId}`);
  }
  return data(
    { ...options, audience, loadedAt: Date.now() },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export async function action(args: Route.ActionArgs) {
  const audienceId = requireAudienceId(args.params.audienceId);
  const form = await args.request.formData();
  const path = `/audiences/${audienceId}`;
  if (form.get('intent') === 'delete') {
    const { error } = await submitToApi(args, {
      failure: deleteFailure,
      path: `${path}/delete`,
      schema: z.undefined(),
    });
    return error === undefined ? redirect('/ads?deleted=1') : { error };
  }
  const { data: audience } = audienceInputSchema.safeParse(readSentAudience(form));
  if (audience === undefined) {
    throw data(null, { status: 400 });
  }
  const { error, field } = await submitToApi(args, {
    failure: saveFailure,
    path: `${path}/settings`,
    schema: z.undefined(),
    init: writeJson(audience),
  });
  return error === undefined ? redirect(`/ads/${audienceId}`) : { error, field };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(saveFailure, () => serverAction());
}

export default function AudienceSettings({ actionData, loaderData }: Route.ComponentProps) {
  const { audience, companyCountries, lists, loadedAt, names, platforms } = loaderData;
  const { id, list, name, targets } = audience;
  const [start] = useState(() => readDraft(audience));
  const moments = useMoments(loadedAt);
  const form = useAudienceForm({
    answer: actionData,
    audienceId: id,
    context: {
      accounts: platforms,
      companyCountries,
      kept: listKeptPlatforms(targets),
      lists,
      names: names.filter((other) => other !== name),
    },
    start,
  });
  const address = `/ads/${id}/settings`;
  return (
    <>
      <Page>
        <PageBar
          title="Audience settings"
          parent={
            <CrumbLink component={Link} to={`/ads/${id}`}>
              {name}
            </CrumbLink>
          }
        />
        <ConnectMessages />
        <AudienceFormPage
          form={form}
          intent="save"
          moments={moments}
          returnTo={address}
          words="Save changes"
          busyWords="Saving"
          end={<DeleteAudience audience={audience} />}
        >
          <FixedList>
            {list !== null && <FixedListName>{list.name}</FixedListName>}
            {form.isListGone && <FormNote>The list was deleted, so nobody new is sent.</FormNote>}
          </FixedList>
        </AudienceFormPage>
        <LeaveDialog
          base={address}
          isChanged={form.isChanged}
          title="Leave without saving your changes?"
        />
      </Page>
      <Outlet />
    </>
  );
}
