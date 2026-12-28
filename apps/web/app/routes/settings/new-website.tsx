import { createdSchema, createSiteSchema } from '@swift-wing/shared';
import { Button, Notice, TextField } from '@swift-wing/ui';
import { useEffect, useRef } from 'react';
import { Form, redirect, useNavigation } from 'react-router';
import { appOrigin } from '../../app-origin.server.ts';
import { loadFromApi, submitToApi, writeJson } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { SettingsPage, SettingsParts } from '../../settings/settings-page.tsx';
import { useMoments } from '../../use-moments.ts';
import { CheckPart } from '../../websites/check-part.tsx';
import { CodePart, NamePart } from '../../websites/install-parts.tsx';
import { RemovedMessage } from '../../websites/removed-message.tsx';
import classes from '../../websites/websites.module.css';
import {
  adminNote,
  sitesRequest,
  websitesAddress,
  writeSiteAddress,
} from '../../websites/websites-page.ts';
import type { Route } from './+types/new-website';

const addFailure = 'We could not add the website. Check your connection and try again.';
const wrongAddress = 'Enter the address of your website, like example.com.';

export function meta() {
  return [{ title: 'Add a website | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { appUrl, isAdmin, sites } = await loadFromApi(args, sitesRequest);
  return {
    appUrl: appUrl ?? appOrigin ?? args.url.origin,
    domains: sites.map(({ domain }) => domain),
    isAdmin,
    loadedAt: Date.now(),
    suggestion: args.url.searchParams.get('address') ?? '',
  };
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const { data: values } = createSiteSchema.safeParse({ domain: form.get('domain') });
  if (values === undefined) {
    return { fieldError: wrongAddress };
  }
  const { code, error, value } = await submitToApi(args, {
    failure: addFailure,
    path: '/sites',
    schema: createdSchema,
    init: writeJson(values),
  });
  if (value !== undefined) {
    return redirect(writeSiteAddress(value.id));
  }
  return code === 'site_exists' ? { fieldError: error } : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(addFailure, () => serverAction());
}

type Answer = { error?: string | undefined; fieldError?: string | undefined };

export default function NewWebsite({ actionData, loaderData }: Route.ComponentProps) {
  const { appUrl, domains, isAdmin, loadedAt, suggestion } = loaderData;
  const moments = useMoments(loadedAt);
  const field = useRef<HTMLInputElement>(null);
  const isAdding = useNavigation().formMethod === 'POST';
  const { error, fieldError }: Answer = isAdding ? {} : (actionData ?? {});

  useEffect(() => {
    if (fieldError !== undefined) {
      field.current?.focus();
    }
  }, [actionData, fieldError]);

  return (
    <SettingsPage
      address={websitesAddress}
      message={<RemovedMessage domains={domains} />}
      problem={error !== undefined && <Notice isAnnounced title={error} />}
    >
      <SettingsParts>
        <NamePart>
          <Form method="post" noValidate preventScrollReset className={classes['addForm']}>
            <TextField
              ref={field}
              label="Address"
              name="domain"
              inputMode="url"
              autoCapitalize="none"
              autoComplete="url"
              spellCheck={false}
              placeholder="example.com"
              defaultValue={suggestion}
              disabled={!isAdmin}
              error={fieldError}
              note={isAdmin ? 'Counts for www and every other name in front of it too.' : adminNote}
            />
            {isAdmin && (
              <Button type="submit" variant="primary" isBusy={isAdding}>
                {isAdding ? 'Adding' : 'Add website'}
              </Button>
            )}
          </Form>
        </NamePart>
        <CodePart site={null} place={null} />
        <CheckPart
          site={null}
          origin={new URL(appUrl).origin}
          moments={moments}
          isChecking={false}
        />
      </SettingsParts>
    </SettingsPage>
  );
}
