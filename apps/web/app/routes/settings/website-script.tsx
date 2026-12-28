import type { Site } from '@swift-wing/shared';
import { Button, Notice, PhoneAction, SelectField, SettingPart } from '@swift-wing/ui';
import { useId } from 'react';
import { data, Form, Outlet, redirect, useNavigation, useSearchParams } from 'react-router';
import { z } from 'zod';
import { appOrigin } from '../../app-origin.server.ts';
import { loadFromApi, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { SettingsPage, SettingsParts } from '../../settings/settings-page.tsx';
import { useLiveReload } from '../../use-live-reload.ts';
import { useMoments } from '../../use-moments.ts';
import { readWebsiteForm } from '../../websites/read-website-form.ts';
import type { WebsiteErrors } from '../../websites/read-website-form.ts';
import { RemovedMessage } from '../../websites/removed-message.tsx';
import { SiteListPart } from '../../websites/site-list-part.tsx';
import { WebsiteSettings } from '../../websites/website-settings.tsx';
import { newWebsiteAddress, sitesRequest, websitesAddress } from '../../websites/websites-page.ts';
import type { Route } from './+types/website-script';

const saveFailure = 'We could not save your changes. Check your connection and try again.';

export function meta() {
  return [{ title: 'Website script | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { appUrl, isAdmin, sites } = await loadFromApi(args, sitesRequest);
  const [first] = sites;
  if (first === undefined) {
    throw redirect(`${newWebsiteAddress}${args.url.search}`);
  }
  return data(
    {
      appUrl: appUrl ?? appOrigin ?? args.url.origin,
      first,
      isAdmin,
      loadedAt: Date.now(),
      sites,
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const { data: siteId } = z.uuid().safeParse(form.get('siteId'));
  if (siteId === undefined) {
    throw data(null, { status: 400 });
  }
  const { change, errors } = readWebsiteForm(form);
  if (errors !== undefined) {
    return { siteId, errors };
  }
  const { error } = await submitToApi(args, {
    failure: saveFailure,
    method: 'PATCH',
    path: `/sites/${siteId}`,
    schema: z.undefined(),
    init: writeJson(change),
  });
  return error === undefined ? { siteId, isSaved: true } : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(saveFailure, () => serverAction());
}

type Answer = {
  error?: string | undefined;
  errors?: WebsiteErrors | undefined;
  isSaved?: boolean | undefined;
  siteId?: string | undefined;
};

type SaveButtonProps = { formId: string; isSaving: boolean; isWide?: boolean };

function SaveButton({ formId, isSaving, isWide }: SaveButtonProps) {
  return (
    <Button type="submit" form={formId} variant="primary" isBusy={isSaving} isWide={isWide}>
      {isSaving ? 'Saving' : 'Save changes'}
    </Button>
  );
}

function SiteChoicePart({ chosen, sites }: { chosen: Site; sites: readonly Site[] }) {
  const [, setParameters] = useSearchParams();
  return (
    <SettingPart title="Website" note="The code and the settings below belong to this one.">
      <SelectField
        label="Website"
        isLabelHidden
        look="form"
        options={sites.map(({ domain, id }) => ({ value: id, label: domain }))}
        value={chosen.id}
        onChange={(site) => {
          setParameters({ site }, { preventScrollReset: true, replace: true });
        }}
      />
    </SettingPart>
  );
}

function readAnswer(actionData: Answer | null | undefined, siteId: string, isSaving: boolean) {
  const answer = isSaving ? {} : (actionData ?? {});
  return answer.siteId === undefined || answer.siteId === siteId ? answer : {};
}

export default function WebsiteScript({ actionData, loaderData }: Route.ComponentProps) {
  const { appUrl, first, isAdmin, loadedAt, sites } = loaderData;
  const moments = useMoments(loadedAt);
  const [parameters] = useSearchParams();
  const site = sites.find(({ id }) => id === parameters.get('site')) ?? first;
  const { formAction, formMethod } = useNavigation();
  const isSaving = formMethod === 'POST' && formAction?.split('?')[0] === websitesAddress;
  const { error, errors, isSaved = false } = readAnswer(actionData, site.id, isSaving);
  const formId = useId();
  const checkFormId = useId();
  useLiveReload(sites.some(({ lastVisitAt }) => lastVisitAt === null));
  return (
    <>
      <SettingsPage
        address={websitesAddress}
        actions={isAdmin && <SaveButton formId={formId} isSaving={isSaving} />}
        message={
          isSaved ? (
            <Notice tone="plain" title="Saved">
              The site follows in a few minutes.
            </Notice>
          ) : (
            <RemovedMessage domains={sites.map(({ domain }) => domain)} />
          )
        }
        problem={error !== undefined && <Notice isAnnounced title={error} />}
      >
        <SettingsParts>
          <Form id={checkFormId} method="post" hidden />
          <SiteListPart
            checkFormId={checkFormId}
            isAdmin={isAdmin}
            moments={moments}
            sites={sites}
          />
          {sites.length > 1 && <SiteChoicePart chosen={site} sites={sites} />}
          <WebsiteSettings
            key={site.id}
            appUrl={appUrl}
            formId={formId}
            isAdmin={isAdmin}
            moments={moments}
            serverErrors={errors}
            site={site}
          />
        </SettingsParts>
        {isAdmin && (
          <PhoneAction>
            <SaveButton formId={formId} isSaving={isSaving} isWide />
          </PhoneAction>
        )}
      </SettingsPage>
      <Outlet />
    </>
  );
}
