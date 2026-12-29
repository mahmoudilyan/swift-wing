import { signalFeedSchema, signalPageSize } from '@swift-wing/shared';
import type { SignalFeed } from '@swift-wing/shared';
import { Button, EmptyState, Notice, VisuallyHidden } from '@swift-wing/ui';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useNavigation, useParams } from 'react-router';
import { PageBody } from '../components/page-body.tsx';
import { PageLinks } from '../components/page-links.tsx';
import { TypedSearch } from '../components/typed-search.tsx';
import type { Moments } from '../describe-time.ts';
import { formatCount, formatNumber } from '../format-count.ts';
import { useLive } from '../use-live.ts';
import { useTitleFocus } from '../use-title-focus.ts';
import { describeSince, describeUsual } from './describe-signals.ts';
import { FeedRows } from './feed-rows.tsx';
import { SignalFilterMenu } from './signal-filter.tsx';
import { describeNothing, firstView, readSignalView, writeSignalView } from './signal-view.ts';
import type { SignalView } from './signal-view.ts';
import { useNewHits } from './use-new-hits.ts';
import { feedAddress, scriptAddress, SignalsBar, trackedAddress } from './signals-bar.tsx';
import classes from './signals.module.css';

const movingPause = 5000;
const quietPause = 30_000;

function useWantedView(view: SignalView) {
  const { location } = useNavigation();
  const { pathname, search } = useLocation();
  const isChanging = location?.pathname === pathname && location.search !== search;
  return {
    isChanging,
    wanted: isChanging ? readSignalView(new URLSearchParams(location.search)) : view,
  };
}

function SilentNotice({
  moments,
  silentSites,
}: Pick<SignalFeed, 'silentSites'> & { moments: Moments }) {
  const [site, ...others] = silentSites;
  if (site === undefined) {
    return null;
  }
  const more =
    others.length === 0 ? '' : ` ${formatCount(others.length, 'other website')} went quiet too.`;
  return (
    <Notice
      title={`No visit from ${site.domain} since ${describeSince(site.lastVisitAt, moments)}`}
      action={
        <Button component={Link} to={scriptAddress}>
          Check the script
        </Button>
      }
    >
      {`There is usually one ${describeUsual(site.usualMinutes)}.${more}`}
    </Notice>
  );
}

function NothingYet() {
  return (
    <EmptyState
      title="Nothing has happened yet"
      actions={
        <Button component={Link} to={trackedAddress}>
          See what you track
        </Button>
      }
    >
      Swiftwing is watching. The first signal shows up here by itself.
    </EmptyState>
  );
}

type NothingFoundProps = {
  counts: SignalFeed['counts'];
  view: SignalView;
  onChange: (part: Partial<SignalView>) => void;
};

function NothingFound({ counts, onChange, view }: NothingFoundProps) {
  const { text, title } = describeNothing(view, counts);
  return (
    <EmptyState
      title={title}
      actions={
        <>
          {view.search !== '' && (
            <Button
              onClick={() => {
                onChange({ search: '' });
              }}
            >
              Clear search
            </Button>
          )}
          {view.filters.length > 0 && (
            <Button
              onClick={() => {
                onChange({ filters: [] });
              }}
            >
              Clear filters
            </Button>
          )}
        </>
      }
    >
      {text}
    </EmptyState>
  );
}

function describeNote({ matching, total, unnamedVisits }: SignalFeed, isNarrowed: boolean) {
  if (isNarrowed) {
    return `${formatNumber(matching)} of ${formatCount(total, 'signal')}`;
  }
  return unnamedVisits === 0
    ? undefined
    : `${formatNumber(unnamedVisits)} more ${unnamedVisits === 1 ? 'visit' : 'visits'} had no company to name`;
}

export type FeedPageProps = {
  children: ReactNode;
  loaded: SignalFeed;
  moments: Moments;
  view: SignalView;
};

export function FeedPage({ children, loaded, moments, view }: FeedPageProps) {
  const navigate = useNavigate();
  const { hitId } = useParams();
  const { isChanging, wanted } = useWantedView(view);
  const query = writeSignalView(view).toString();
  const { value } = useLive({
    loaded,
    address: `${feedAddress}/live?${query}`,
    schema: signalFeedSchema,
    readPause: ({ hits }) =>
      hits.some(({ outcome }) => outcome.state === 'running') ? movingPause : quietPause,
  });
  const hits = useNewHits(value.hits);
  const isNarrowed = view.search !== '' || view.filters.length > 0;
  useTitleFocus(view.page);

  function change(part: Partial<SignalView>) {
    const search = writeSignalView({ ...wanted, page: firstView.page, ...part }).toString();
    void navigate({ search }, { preventScrollReset: true, replace: true });
  }

  const nothing =
    value.total === 0 ? (
      <NothingYet />
    ) : (
      <NothingFound counts={value.counts} view={view} onChange={change} />
    );
  return (
    <>
      <SignalsBar
        view={feedAddress}
        count={`${formatNumber(value.thisMonth)} this month`}
        note={describeNote(value, isNarrowed)}
        isNarrowed={isNarrowed}
      >
        <TypedSearch
          label="Search companies"
          search={view.search}
          onSearch={(search) => {
            change({ search });
          }}
        />
        <SignalFilterMenu
          counts={value.counts}
          filters={wanted.filters}
          onChange={(filters) => {
            change({ filters });
          }}
        />
      </SignalsBar>
      <SilentNotice moments={moments} silentSites={value.silentSites} />
      <VisuallyHidden role="status">
        {isNarrowed && `${formatCount(value.matching, 'signal')} found`}
      </VisuallyHidden>
      <div className={classes['body']}>
        <div className={classes['rows']} aria-busy={isChanging}>
          <FeedRows hits={hits} moments={moments} openHitId={hitId} search={query} />
          {hits.length === 0 && <div className={classes['nothing']}>{nothing}</div>}
          {value.matching > signalPageSize && (
            <PageBody>
              <PageLinks itemCount={value.matching} page={view.page} size={signalPageSize} />
            </PageBody>
          )}
        </div>
        {children}
      </div>
    </>
  );
}
