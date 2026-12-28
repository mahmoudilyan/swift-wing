import { connectionsSchema, platformLabels, platformSchema } from '@swift-wing/shared';
import type { PlatformConnection } from '@swift-wing/shared';
import { Notice, SettingPart } from '@swift-wing/ui';
import { useEffect, useState } from 'react';
import { data, Outlet, redirect } from 'react-router';
import { z } from 'zod';
import { loadFromApi, submitToApi } from '../../call-api.server.ts';
import { catchSendFailure } from '../../catch-send-failure.ts';
import { AccountRow } from '../../connect/account-row.tsx';
import classes from '../../connect/account-row.module.css';
import { ConnectMessages } from '../../connect/connect-messages.tsx';
import { DisconnectDialog } from '../../connect/disconnect-dialog.tsx';
import { accountsAddress } from '../../connect/sign-in-end.ts';
import { SettingsPage, SettingsParts } from '../../settings/settings-page.tsx';
import { useLiveReload } from '../../use-live-reload.ts';
import { useMoments } from '../../use-moments.ts';
import { useTakenParameters } from '../../use-taken-parameters.ts';
import type { Route } from './+types/connected-accounts';

const disconnectFailure =
  'We could not disconnect the account. Check your connection and try again.';
const disconnectSchema = z.object({ connectionId: z.uuid(), platform: platformSchema });
const doneNames = ['disconnected'] as const;

export function meta() {
  return [{ title: 'Connected accounts | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const { platforms } = await loadFromApi(args, {
    path: '/connections',
    schema: connectionsSchema,
  });
  return data(
    { accounts: platforms, loadedAt: Date.now() },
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
    ? redirect(`${accountsAddress}?disconnected=${wanted.platform}`)
    : { error };
}

export function clientAction({ serverAction }: Route.ClientActionArgs) {
  return catchSendFailure(disconnectFailure, () => serverAction());
}

function DisconnectedMessage({ accounts }: { accounts: readonly PlatformConnection[] }) {
  const { disconnected } = useTakenParameters(doneNames);
  const { platform } =
    accounts.find((account) => account.platform === disconnected && account.connection === null) ??
    {};

  useEffect(() => {
    if (platform !== undefined) {
      document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }
  }, [platform]);

  return (
    platform !== undefined && (
      <Notice tone="plain" title={`${platformLabels[platform]} is disconnected.`}>
        {platform === 'linkedin'
          ? 'To remove Swiftwing there too, open Permitted services in your LinkedIn settings.'
          : undefined}
      </Notice>
    )
  );
}

const parts = [
  {
    title: 'Ad platforms',
    note: 'Swiftwing changes audiences there, never ads or budgets.',
    platforms: ['linkedin', 'meta', 'google_ads'],
  },
  {
    title: 'Used in workflows',
    note: 'Where a workflow can send leads or messages.',
    platforms: ['hubspot', 'slack'],
  },
];

export default function ConnectedAccounts({ loaderData }: Route.ComponentProps) {
  const { accounts, loadedAt } = loaderData;
  const moments = useMoments(loadedAt);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const leaving = accounts.find(
    ({ connection }) => leavingId !== null && connection?.id === leavingId,
  );
  useLiveReload(false);
  return (
    <>
      <SettingsPage
        address={accountsAddress}
        message={<DisconnectedMessage accounts={accounts} />}
        problem={<ConnectMessages accounts={accounts} />}
      >
        <SettingsParts>
          {parts.map(({ note, platforms, title }) => (
            <SettingPart key={title} title={title} note={note} width={720}>
              <div className={classes['rows']}>
                {accounts
                  .filter(({ platform }) => platforms.includes(platform))
                  .map((account) => (
                    <AccountRow
                      key={account.platform}
                      account={account}
                      moments={moments}
                      onDisconnect={setLeavingId}
                    />
                  ))}
              </div>
            </SettingPart>
          ))}
        </SettingsParts>
      </SettingsPage>
      {leaving !== undefined && leavingId !== null && (
        <DisconnectDialog
          account={leaving}
          connectionId={leavingId}
          onClose={() => {
            setLeavingId(null);
          }}
        />
      )}
      <Outlet />
    </>
  );
}
