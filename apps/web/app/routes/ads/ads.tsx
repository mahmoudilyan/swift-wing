import { adPlatformSchema, audienceListSchema, connectionsSchema } from '@swift-wing/shared';
import type { AudienceSummary, PlatformConnection } from '@swift-wing/shared';
import {
  Button,
  EmptyState,
  IconButton,
  Page,
  PageBar,
  SearchField,
  ViewBar,
  VisuallyHidden,
} from '@swift-wing/ui';
import { useState } from 'react';
import { data, Link, Outlet, useSearchParams } from 'react-router';
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { FilterButton } from '../../ads/audience-filter.tsx';
import {
  describeRowCount,
  filterRows,
  isWaiting,
  listRows,
  readFilter,
  writeFilter,
} from '../../ads/audience-rows.ts';
import type { AudienceFilter } from '../../ads/audience-rows.ts';
import { AudienceTable } from '../../ads/audience-table.tsx';
import classes from '../../ads/ads-page.module.css';
import { loadFromApi } from '../../call-api.server.ts';
import { AccountNotices } from '../../connect/account-notices.tsx';
import { ConnectMessages } from '../../connect/connect-messages.tsx';
import { PlatformConnectRows } from '../../connect/platform-connect-row.tsx';
import { useLiveReload } from '../../use-live-reload.ts';
import { useMoments } from '../../use-moments.ts';
import { useTakenParameters } from '../../use-taken-parameters.ts';
import type { Route } from './+types/ads';

const address = '/ads';
const doneNames = ['made', 'deleted'] as const;

export function meta() {
  return [{ title: 'Ad audiences | Swiftwing' }];
}

export async function loader(args: Route.LoaderArgs) {
  const [{ audiences }, { platforms }] = await Promise.all([
    loadFromApi(args, { path: '/audiences', schema: audienceListSchema }),
    loadFromApi(args, { path: '/connections', schema: connectionsSchema }),
  ]);
  const accounts = platforms.filter(({ platform }) => adPlatformSchema.safeParse(platform).success);
  return data(
    { accounts, audiences, loadedAt: Date.now() },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export function shouldRevalidate({
  currentUrl,
  defaultShouldRevalidate,
  formMethod,
  nextUrl,
}: ShouldRevalidateFunctionArgs) {
  const isFiltering =
    formMethod === undefined &&
    currentUrl.pathname === nextUrl.pathname &&
    currentUrl.search !== nextUrl.search &&
    !nextUrl.searchParams.has('connected');
  return !isFiltering && defaultShouldRevalidate;
}

function DoneMessage({ audiences }: { audiences: readonly AudienceSummary[] }) {
  const { deleted, made } = useTakenParameters(doneNames);
  const madeAudience = audiences.find(({ id }) => id === made);
  return (
    <VisuallyHidden role="status">
      {madeAudience !== undefined && `${madeAudience.name} was made`}
      {deleted !== undefined && 'The audience was deleted'}
    </VisuallyHidden>
  );
}

function NoAccount({ accounts }: { accounts: readonly PlatformConnection[] }) {
  return (
    <>
      <PageBar title="Ad audiences" />
      <ConnectMessages />
      <div className={classes['belowBar']}>
        <div className={classes['noAccount']}>
          <EmptyState title="Show ads to the people in your lists">
            Connect an ad account, then send it a list. Swiftwing adds and removes people as the
            list changes. You make and pay for the ads on the platform.
          </EmptyState>
          <PlatformConnectRows accounts={accounts} returnTo={address} />
        </div>
      </div>
    </>
  );
}

function useAudienceFilter() {
  const [parameters, setParameters] = useSearchParams();
  const filter = readFilter(parameters);
  const [search, setSearch] = useState(filter.search);
  return {
    filter: { ...filter, search },
    setFilter: (next: AudienceFilter) => {
      setSearch(next.search);
      setParameters((current) => writeFilter(current, next), {
        preventScrollReset: true,
        replace: true,
      });
    },
  };
}

function ConnectLink({ isWide = false }: { isWide?: boolean }) {
  return (
    <Button
      size="action"
      icon="connect"
      component={Link}
      to="/ads/connect"
      preventScrollReset
      isWide={isWide}
    >
      Connect ad account
    </Button>
  );
}

function NewAudienceLink() {
  return (
    <Button variant="primary" icon="plus" component={Link} to="/ads/new">
      New audience
    </Button>
  );
}

type AudiencesProps = Route.ComponentProps['loaderData'];

function Audiences({ accounts, audiences, loadedAt }: AudiencesProps) {
  const moments = useMoments(loadedAt);
  const { filter, setFilter } = useAudienceFilter();
  const rows = listRows(audiences);
  return (
    <>
      <PageBar
        title="Ad audiences"
        count={describeRowCount(rows)}
        actions={
          <>
            <ConnectLink />
            {rows.length > 0 && <NewAudienceLink />}
          </>
        }
        phoneAction={
          <IconButton
            size="phone"
            icon="plus"
            label="New audience"
            component={Link}
            to="/ads/new"
          />
        }
      />
      <ConnectMessages />
      {rows.length > 0 && (
        <ViewBar note="Syncing costs no credits">
          <SearchField
            label="Search audiences"
            placeholder="Search audiences"
            value={filter.search}
            onChange={(search) => {
              setFilter({ ...filter, search });
            }}
          />
          <FilterButton filter={filter} onChange={setFilter} />
        </ViewBar>
      )}
      <AccountNotices accounts={accounts} moments={moments} returnTo={address} />
      {rows.length === 0 ? (
        <div className={classes['noAudience']}>
          <EmptyState title="No audiences yet" actions={<NewAudienceLink />}>
            Pick a list and Swiftwing keeps an audience the same as it, on LinkedIn, Meta or Google
            Ads.
          </EmptyState>
        </div>
      ) : (
        <AudienceTable
          rows={filterRows(rows, filter)}
          moments={moments}
          onShowAll={() => {
            setFilter({ search: '', platforms: [], statuses: [] });
          }}
        />
      )}
      <div className={classes['phoneConnect']}>
        <ConnectLink isWide />
      </div>
    </>
  );
}

export default function Ads({ loaderData }: Route.ComponentProps) {
  const { accounts, audiences } = loaderData;
  const hasAccount = accounts.some(({ state }) => state === 'connected' || state === 'signed_out');
  useLiveReload(audiences.some(({ targets }) => targets.some(isWaiting)));
  return (
    <>
      <Page>
        <DoneMessage audiences={audiences} />
        {hasAccount || audiences.length > 0 ? (
          <Audiences {...loaderData} />
        ) : (
          <NoAccount accounts={accounts} />
        )}
      </Page>
      <Outlet />
    </>
  );
}
