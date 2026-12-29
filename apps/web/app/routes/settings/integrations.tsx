import { connectionsSchema, integrationsSchema, platformSchema } from '@swift-wing/shared';
import { Button, EmptyState, SearchField } from '@swift-wing/ui';
import { useState } from 'react';
import { data, Link, Outlet, redirect, useParams } from 'react-router';
import { z } from 'zod';
import { loadFromApi, submitToApi } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import {
  integrationsAddress,
  listIntegrationGroups,
  pickUses,
  searchIntegrations,
} from '../../integrations/describe-integrations.ts';
import { DisconnectDialog } from '../../integrations/disconnect-dialog.tsx';
import {
  IntegrationMessage,
  IntegrationProblem,
  useIntegrationEnd,
} from '../../integrations/integration-messages.tsx';
import { IntegrationRows } from '../../integrations/integration-rows.tsx';
import type { IntegrationsOutlet } from '../../integrations/integrations-outlet.ts';
import classes from '../../integrations/integrations.module.css';
import { SettingsPage, SettingsParts } from '../../settings/settings-page.tsx';
import { useLiveReload } from '../../use-live-reload.ts';
import { useMoments } from '../../use-moments.ts';
import type { Route } from './+types/integrations';

const disconnectFailure =
  'We could not disconnect the account. Check your connection and try again.';
const disconnectSchema = z.object({ connectionId: z.uuid(), platform: platformSchema });

export function meta() {
  return [{ title: 'Integrations | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const [{ platforms }, integrations] = await Promise.all([
    loadFromApi(args, { path: '/connections', schema: connectionsSchema }),
    loadFromApi(args, { path: '/integrations', schema: integrationsSchema }),
  ]);
  return data(
    { loaded: { ...integrations, accounts: platforms }, loadedAt: Date.now() },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData();
  const { data: wanted } = disconnectSchema.safeParse(Object.fromEntries(form));
  if (wanted === undefined) {
    throw data(null, { status: 400 });
  }
  const { error } = await submitToApi(args, {
    failure: disconnectFailure,
    path: `/connections/${wanted.connectionId}/disconnect`,
    schema: z.undefined(),
  });
  return error === undefined
    ? redirect(`${integrationsAddress}?disconnected=${wanted.platform}`)
    : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(disconnectFailure, () => serverAction());
}

function NoIntegration({ canCall, search }: { canCall: boolean; search: string }) {
  return (
    <div className={classes['nothing']}>
      <EmptyState
        title={`No ${search} here`}
        actions={
          canCall && (
            <Button
              variant="primary"
              icon="webhook"
              component={Link}
              to={`${integrationsAddress}/webhooks`}
            >
              Set up a webhook
            </Button>
          )
        }
      >
        {canCall
          ? 'A webhook can send it every lead and signal today.'
          : 'Try another word, or clear the search.'}
      </EmptyState>
    </div>
  );
}

export default function IntegrationsPage({ loaderData }: Route.ComponentProps) {
  const { loaded, loadedAt } = loaderData;
  const moments = useMoments(loadedAt);
  const { integration } = useParams();
  const [search, setSearch] = useState('');
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const end = useIntegrationEnd(loaded);
  useLiveReload(false);
  const leaving = loaded.accounts.find(
    ({ connection }) => leavingId !== null && connection?.id === leavingId,
  );
  const groups = searchIntegrations(listIntegrationGroups(loaded, moments), search);
  const field = (
    <SearchField
      isWide
      label="Search integrations"
      placeholder="Search integrations"
      value={search}
      onChange={setSearch}
    />
  );
  const context: IntegrationsOutlet = { loaded, moments, onDisconnect: setLeavingId };
  return (
    <>
      <SettingsPage
        address={integrationsAddress}
        actions={
          <div role="search" className={classes['search']}>
            {field}
          </div>
        }
        phoneTools={
          <div role="search" className={classes['phoneSearch']}>
            {field}
          </div>
        }
        message={<IntegrationMessage end={end} loaded={loaded} />}
        problem={<IntegrationProblem end={end} loaded={loaded} moments={moments} />}
      >
        <div className={classes['body']}>
          <div className={classes['groups']}>
            {groups.length === 0 ? (
              <NoIntegration search={search.trim()} canCall={loaded.webhook.setUp} />
            ) : (
              <SettingsParts>
                <IntegrationRows groups={groups} openSlug={integration} />
              </SettingsParts>
            )}
          </div>
          <Outlet context={context} />
        </div>
      </SettingsPage>
      {leaving !== undefined && leavingId !== null && (
        <DisconnectDialog
          platform={leaving.platform}
          uses={pickUses(loaded.uses, leaving.platform)}
          connectionId={leavingId}
          onClose={() => {
            setLeavingId(null);
          }}
        />
      )}
    </>
  );
}
