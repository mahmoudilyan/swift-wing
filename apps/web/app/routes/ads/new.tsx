import {
  audienceOptionsSchema,
  createAudienceSchema,
  createdAudienceSchema,
} from '@swift-wing/shared';
import { Button, CrumbLink, EmptyState, Page, PageBar } from '@swift-wing/ui';
import { randomUUID } from 'node:crypto';
import { useState } from 'react';
import { data, Link, Outlet, redirect } from 'react-router';
import { startDraft } from '../../ads/audience-draft.ts';
import { ListField } from '../../ads/audience-fields.tsx';
import { AudienceFormPage } from '../../ads/audience-form.tsx';
import { LeaveDialog } from '../../ads/leave-dialog.tsx';
import { readSentAudience } from '../../ads/read-sent-audience.server.ts';
import { useAudienceForm } from '../../ads/use-audience-form.ts';
import type { FormAnswer } from '../../ads/use-audience-form.ts';
import classes from '../../ads/ads-page.module.css';
import { loadFromApi, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { ConnectMessages } from '../../connect/connect-messages.tsx';
import type { PageHandle } from '../../shell/read-page-frame.ts';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/new';

export const handle: PageHandle = { hidesPhoneTabs: true };

const address = '/ads/new';
const createFailure = 'We could not make the audience. Check your connection and try again.';

export function meta() {
  return [{ title: 'New audience | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const options = await loadFromApi(args, {
    path: '/audiences/options',
    schema: audienceOptionsSchema,
  });
  const wanted = args.url.searchParams.get('list');
  const listId = options.lists.find(({ id }) => id === wanted)?.id ?? null;
  return data(
    { ...options, listId, loadedAt: Date.now(), requestId: randomUUID() },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const { data: audience } = createAudienceSchema.safeParse({
    ...readSentAudience(form),
    requestId: form.get('requestId'),
  });
  if (audience === undefined) {
    throw data(null, { status: 400 });
  }
  const { error, field, value } = await submitToApi(args, {
    failure: createFailure,
    path: '/audiences',
    schema: createdAudienceSchema,
    init: writeJson(audience),
  });
  return error === undefined ? redirect(`/ads?made=${value.id}`) : { error, field };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(createFailure, () => serverAction());
}

function NewAudienceBar() {
  return (
    <PageBar
      title="New audience"
      parent={
        <CrumbLink component={Link} to="/ads">
          Ad audiences
        </CrumbLink>
      }
      actions={
        <Button variant="quiet" component={Link} to="/ads">
          Discard
        </Button>
      }
    />
  );
}

function NoLists() {
  return (
    <div className={classes['noAudience']}>
      <EmptyState
        title="Make a list first"
        actions={
          <Button variant="primary" icon="plus" component={Link} to="/lists/new">
            New list
          </Button>
        }
      >
        An audience is made from the people in a list.
      </EmptyState>
    </div>
  );
}

type NewAudienceProps = Pick<Route.ComponentProps, 'loaderData'> & { answer: FormAnswer };

function NewAudience({ answer, loaderData }: NewAudienceProps) {
  const { companyCountries, lists, loadedAt, names, platforms } = loaderData;
  const [requestId] = useState(loaderData.requestId);
  const [start] = useState(() => startDraft(loaderData.listId));
  const moments = useMoments(loadedAt);
  const form = useAudienceForm({
    answer,
    context: { accounts: platforms, companyCountries, kept: null, lists, names },
    start,
  });
  const { listId } = form.values;
  return (
    <>
      <AudienceFormPage
        form={form}
        intent="create"
        moments={moments}
        requestId={requestId}
        returnTo={listId === null ? address : `${address}?list=${listId}`}
        words="Create audience"
        busyWords="Creating audience"
      >
        <ListField form={form} />
      </AudienceFormPage>
      <LeaveDialog
        base={address}
        isChanged={form.isChanged}
        title="Leave without making this audience?"
      />
    </>
  );
}

export default function NewAudiencePage({ actionData, loaderData }: Route.ComponentProps) {
  return (
    <>
      <Page>
        <NewAudienceBar />
        <ConnectMessages />
        {loaderData.lists.length === 0 ? (
          <NoLists />
        ) : (
          <NewAudience answer={actionData} loaderData={loaderData} />
        )}
      </Page>
      <Outlet />
    </>
  );
}
