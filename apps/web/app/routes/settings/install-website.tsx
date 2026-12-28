import { installCheckSchema } from '@swift-wing/shared';
import { Button, Notice, TextField } from '@swift-wing/ui';
import { data, Link, redirect, useNavigation } from 'react-router';
import { appOrigin } from '../../app-origin.server.ts';
import { loadFromApi, submitToApi } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { SettingsPage, SettingsParts } from '../../settings/settings-page.tsx';
import { useLiveReload } from '../../use-live-reload.ts';
import { useMoments } from '../../use-moments.ts';
import { CheckPart } from '../../websites/check-part.tsx';
import { CodePart, NamePart } from '../../websites/install-parts.tsx';
import {
  checkFailure,
  placeScript,
  sitesRequest,
  websitesAddress,
  writeSettingsAddress,
} from '../../websites/websites-page.ts';
import type { Route } from './+types/install-website';

export function meta() {
  return [{ title: 'Install the website script | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { appUrl, sites } = await loadFromApi(args, sitesRequest);
  const site = sites.find(({ id }) => id === args.params.siteId);
  if (site === undefined) {
    throw redirect(websitesAddress);
  }
  return data(
    { appUrl: appUrl ?? appOrigin ?? args.url.origin, loadedAt: Date.now(), site },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export async function action(args: Route.ActionArgs) {
  const { error } = await submitToApi(args, {
    failure: checkFailure,
    path: `/sites/${encodeURIComponent(args.params.siteId)}/check`,
    schema: installCheckSchema,
  });
  return error === undefined ? null : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(checkFailure, () => serverAction());
}

export default function InstallWebsite({ actionData, loaderData }: Route.ComponentProps) {
  const { appUrl, loadedAt, site } = loaderData;
  const moments = useMoments(loadedAt);
  const isChecking = useNavigation().formMethod === 'POST';
  const error = isChecking ? undefined : actionData?.error;
  useLiveReload(site.lastVisitAt === null);
  return (
    <SettingsPage
      address={websitesAddress}
      actions={
        <Button component={Link} to={writeSettingsAddress(site.id)}>
          All settings
        </Button>
      }
      problem={error !== undefined && <Notice isAnnounced title={error} />}
    >
      <SettingsParts key={site.id}>
        <NamePart>
          <TextField
            label="Address"
            value={site.domain}
            readOnly
            note="Counts for www and every other name in front of it too."
          />
        </NamePart>
        <CodePart site={site} place={placeScript(site, appUrl)} />
        <CheckPart
          site={site}
          origin={new URL(appUrl).origin}
          moments={moments}
          isChecking={isChecking}
        />
      </SettingsParts>
    </SettingsPage>
  );
}
